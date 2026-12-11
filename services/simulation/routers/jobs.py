import os
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from redis import Redis
from rq import Queue, Retry
from sqlalchemy.orm import Session

from access import (
    CurrentUser,
    can_generate_city,
    can_run_simulation,
    can_view_city,
    can_view_job,
    get_current_user,
)
from db import get_postgres_session, get_timescale_session
from models import City, JunctionState, PipeState, SimulationJob, SinkState
from schemas import GenerateJobRequest, JobResponse, RunSummary, SimulateJobRequest
from summary import summarise
from worker.tasks import on_job_lost, run_generation, run_simulation

router = APIRouter(prefix="/jobs", tags=["jobs"])

# Generous: a day on a mid-sized city takes a few seconds.
SIMULATION_TIMEOUT_PER_DAY_SECONDS = 600

# The largest city of the densest style takes about a minute on a laptop core;
# the queue's default of three minutes is too close to that on a busy node.
GENERATION_TIMEOUT_SECONDS = 900

# A job whose worker disappears mid-run (a killed pod, a lost node) is run
# once more by another worker. Both tasks write their results in one
# transaction at the end, so a second run starts from a clean state.
IF_THE_WORKER_IS_LOST = {"retry": Retry(max=1), "on_failure": on_job_lost}


def _redis() -> Redis:
    return Redis.from_url(os.environ["REDIS_URL"])


def _hours_total(job: SimulationJob) -> Optional[int]:
    """Every hour of every day of a simulation. None for a generation."""
    params = job.params or {}
    if job.type != "simulate" or not params.get("start_date") or not params.get("end_date"):
        return None
    days = (date.fromisoformat(params["end_date"]) - date.fromisoformat(params["start_date"])).days + 1
    return days * 24


def _job_response(job: SimulationJob) -> JobResponse:
    return JobResponse(
        job_id=str(job.id),
        status=job.status,
        type=job.type,
        city_id=job.city_id,
        created_at=job.created_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
        params=job.params or {},
        hours_done=job.hours_done,
        hours_total=_hours_total(job),
    )


def _get_visible_job(db: Session, user: CurrentUser, job_id: uuid.UUID) -> SimulationJob:
    """Load a job the user may see. A job the user may not see looks missing,
    so job ids cannot be probed."""
    job = db.query(SimulationJob).filter(SimulationJob.id == job_id).first()
    if not job or not can_view_job(db, user, job):
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.post("/simulate", response_model=JobResponse, status_code=202)
def submit_simulation(
    req: SimulateJobRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_postgres_session),
):
    if not can_view_city(db, user, req.city_id):
        raise HTTPException(status_code=404, detail="City not found")
    if not can_run_simulation(db, user, req.city_id):
        raise HTTPException(status_code=403, detail="Not allowed to run simulations on this city")

    job = SimulationJob(
        city_id=req.city_id,
        type="simulate",
        status="queued",
        created_by=user.id,
        params=req.params(),
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    # The worker reads everything it needs from the job row. The timeout
    # scales with the number of days, since a month takes 30 times a day.
    q = Queue("simulation", connection=_redis())
    q.enqueue(
        run_simulation,
        str(job.id),
        job_timeout=SIMULATION_TIMEOUT_PER_DAY_SECONDS * len(req.days()),
        **IF_THE_WORKER_IS_LOST,
    )

    return _job_response(job)


@router.post("/generate", response_model=JobResponse, status_code=202)
def submit_generation(
    req: GenerateJobRequest,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_postgres_session),
):
    if not can_generate_city(user):
        raise HTTPException(status_code=403, detail="Not allowed to generate cities")

    # A name is unique among the cities of one owner, so only the requester's
    # own cities can make it taken: what other users named their cities is
    # none of their business. Without this check the job would be accepted
    # and fail later in the worker, where the requester gets no reason. Two
    # requests at the same moment can still both pass, and then the second
    # job fails on the database constraint.
    taken = db.query(City.id).filter(City.owner_id == user.id, City.name == req.name).first()
    if taken:
        raise HTTPException(status_code=409, detail="A city with this name already exists")

    job = SimulationJob(city_id=None, type="generate", status="queued", created_by=user.id, params=req.params())
    db.add(job)
    db.commit()
    db.refresh(job)

    # The city always belongs to the authenticated user, whatever the body says
    payload = {**req.params(), "owner_id": user.id}

    q = Queue("generation", connection=_redis())
    q.enqueue(
        run_generation,
        str(job.id),
        payload,
        job_timeout=GENERATION_TIMEOUT_SECONDS,
        **IF_THE_WORKER_IS_LOST,
    )

    return _job_response(job)


@router.get("", response_model=list[JobResponse])
def list_jobs(
    city_id: int,
    type: Optional[Literal["generate", "simulate"]] = None,
    status: Optional[Literal["queued", "started", "finished", "failed"]] = None,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_postgres_session),
):
    """Jobs of one city, newest first. This is how a user who cannot run
    simulations (a viewer of a shared city) finds results to look at."""
    if not can_view_city(db, user, city_id):
        raise HTTPException(status_code=404, detail="City not found")

    query = db.query(SimulationJob).filter(SimulationJob.city_id == city_id)
    if type is not None:
        query = query.filter(SimulationJob.type == type)
    if status is not None:
        query = query.filter(SimulationJob.status == status)

    return [_job_response(job) for job in query.order_by(SimulationJob.created_at.desc()).all()]


@router.get("/unfinished", response_model=list[JobResponse])
def list_unfinished_jobs(
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_postgres_session),
):
    """The caller's own jobs that have not ended yet, generations and
    simulations, oldest first.

    This is how a page that was reloaded, or opened in another tab, goes on
    showing what the user has started. A generation could not be found any
    other way: it has no city until it has finished. Only the caller's own:
    an administrator sees every city, but what others have started is not
    shown to them as their own work."""
    jobs = (
        db.query(SimulationJob)
        .filter(SimulationJob.created_by == user.id, SimulationJob.status.in_(("queued", "started")))
        .order_by(SimulationJob.created_at)
        .all()
    )
    return [_job_response(job) for job in jobs]


# Declared after /unfinished: a job id is a UUID, and "unfinished" is not one.
@router.get("/{job_id}", response_model=JobResponse)
def get_job(
    job_id: uuid.UUID,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_postgres_session),
):
    return _job_response(_get_visible_job(db, user, job_id))


def _get_finished_job(db: Session, user: CurrentUser, job_id: uuid.UUID) -> SimulationJob:
    job = _get_visible_job(db, user, job_id)
    if job.status not in ("finished", "completed"):
        raise HTTPException(status_code=409, detail=f"Job status is '{job.status}', not 'finished'")
    return job


@router.get("/{job_id}/summary", response_model=RunSummary)
def get_summary(
    job_id: uuid.UUID,
    user: CurrentUser = Depends(get_current_user),
    pg: Session = Depends(get_postgres_session),
    ts: Session = Depends(get_timescale_session),
) -> Any:
    """A finished simulation in figures: pressure, consumption and anomalies by
    the hour, the wear of the network at the end, the components that became
    anomalous. This is what an overview shows; the full hourly state of every
    component is in /results."""
    job = _get_finished_job(pg, user, job_id)
    if job.type != "simulate":
        raise HTTPException(status_code=404, detail="Job not found")
    return summarise(pg, ts, job)


@router.get("/{job_id}/results")
def get_results(
    job_id: uuid.UUID,
    day: Optional[date] = Query(None, alias="date"),
    user: CurrentUser = Depends(get_current_user),
    pg: Session = Depends(get_postgres_session),
    ts: Session = Depends(get_timescale_session),
) -> Any:
    """Hourly states of every component, for the whole run or for one day of it.

    A month on a city is tens of megabytes, so clients that show a run load it
    day by day with ?date=YYYY-MM-DD.
    """
    job = _get_finished_job(pg, user, job_id)

    def rows_of(model, component_id):
        # Results are scoped to the job, not the city: every run on a city
        # writes its own rows, and only this job's rows are its results.
        query = ts.query(model).filter(model.job_id == job.id)
        if day is not None:
            day_start = datetime.combine(day, time.min, tzinfo=timezone.utc)
            query = query.filter(model.time >= day_start, model.time < day_start + timedelta(days=1))
        return query.order_by(model.time, component_id).all()

    return {
        "junctions": [
            {
                "time": s.time.isoformat(),
                "junction_id": s.junction_id,
                "p_bar": s.p_bar,
                "wear": s.wear,
                "anomaly": s.anomaly,
                "details": s.details or {},
            }
            for s in rows_of(JunctionState, JunctionState.junction_id)
        ],
        "pipes": [
            {
                "time": s.time.isoformat(),
                "pipe_id": s.pipe_id,
                "v_mean_m_per_s": s.v_mean_m_per_s,
                "p_from_bar": s.p_from_bar,
                "p_to_bar": s.p_to_bar,
                "mdot_kg_per_s": s.mdot_kg_per_s,
                "wear": s.wear,
                "anomaly": s.anomaly,
                "details": s.details or {},
            }
            for s in rows_of(PipeState, PipeState.pipe_id)
        ],
        "sinks": [
            {
                "time": s.time.isoformat(),
                "sink_id": s.sink_id,
                "mdot_kg_per_s": s.mdot_kg_per_s,
                "wear": s.wear,
                "anomaly": s.anomaly,
                "details": s.details or {},
            }
            for s in rows_of(SinkState, SinkState.sink_id)
        ],
    }
