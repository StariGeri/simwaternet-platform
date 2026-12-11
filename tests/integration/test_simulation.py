"""Simulation jobs: the asynchronous lifecycle, results, and who may do what."""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from client import (
    DEFAULT_SEED,
    run_in_worker,
    run_simulation,
    submit_simulation,
    unique,
    wait_for_job,
)

HOURS_PER_RUN = 24
CAN_VIEW = ["admin", "owner", "shared_operator", "shared_viewer"]
CANNOT_VIEW = ["stranger_operator", "stranger_viewer"]


def results_of(api, job) -> dict:
    resp = api.get(f"/api/simulation/jobs/{job['job_id']}/results")
    assert resp.status_code == 200, resp.text
    return resp.json()


def summary_of(api, job) -> dict:
    resp = api.get(f"/api/simulation/jobs/{job['job_id']}/summary")
    assert resp.status_code == 200, resp.text
    return resp.json()


# --- asynchronous lifecycle --------------------------------------------------


def test_submission_returns_immediately_and_the_job_finishes_later(owner, city):
    started = time.monotonic()
    job = submit_simulation(owner.api, city["id"])
    elapsed = time.monotonic() - started

    assert job["type"] == "simulate"
    assert job["status"] == "queued"
    assert job["city_id"] == city["id"]
    assert elapsed < 2, f"submitting took {elapsed:.1f}s, the request must not wait for the simulation"

    assert wait_for_job(owner.api, job["job_id"])["status"] == "finished"


def test_a_run_tells_how_many_of_its_hours_it_has_computed_as_it_goes(owner, city):
    job = submit_simulation(owner.api, city["id"], start_date="2026-03-02", end_date="2026-03-04")
    assert (job["hours_done"], job["hours_total"]) == (None, 72)  # three days, not started yet

    counted = []
    deadline = time.monotonic() + 300
    while job["status"] not in ("finished", "failed"):
        assert time.monotonic() < deadline, f"the run is still '{job['status']}'"
        time.sleep(0.1)
        job = owner.api.get(f"/api/simulation/jobs/{job['job_id']}").json()
        if job["status"] == "started":
            counted.append(job["hours_done"])

    assert job["status"] == "finished"
    assert (job["hours_done"], job["hours_total"]) == (72, 72)
    # counted up while it ran, never back
    assert counted == sorted(counted), counted
    assert any(0 < hours < 72 for hours in counted), f"no count between the first and the last hour: {counted}"


def test_results_are_not_served_before_the_job_has_finished(owner, city):
    # Three jobs behind each other: the last one cannot have finished yet.
    jobs = [submit_simulation(owner.api, city["id"]) for _ in range(3)]
    last = jobs[-1]

    early = owner.api.get(f"/api/simulation/jobs/{last['job_id']}/results")
    assert early.status_code == 409
    assert owner.api.get(f"/api/simulation/jobs/{last['job_id']}/summary").status_code == 409

    for job in jobs:
        assert wait_for_job(owner.api, job["job_id"])["status"] == "finished"
    assert owner.api.get(f"/api/simulation/jobs/{last['job_id']}/results").status_code == 200


def test_jobs_submitted_at_the_same_time_all_complete_with_their_own_results(owner, city):
    count = 4
    with ThreadPoolExecutor(max_workers=count) as pool:
        jobs = list(pool.map(lambda _: submit_simulation(owner.api, city["id"]), range(count)))

    assert len({job["job_id"] for job in jobs}) == count
    for job in jobs:
        assert wait_for_job(owner.api, job["job_id"])["status"] == "finished"

    expected_rows = HOURS_PER_RUN * len(city["junctions"])
    for job in jobs:
        assert len(results_of(owner.api, job)["junctions"]) == expected_rows


# Run inside a worker with the job id as argument. The results of the job are
# already stored; the job record is left the way a worker lost at the worst
# moment leaves it, the queue's reaction to the loss is replayed, and the task
# runs again. Prints the rows the job has per table before and after, as JSON
# on the last line (the simulator prints too).
RERUN_AFTER_A_LOST_WORKER = """
import json, sys
from types import SimpleNamespace
from sqlalchemy import text
from db import PostgresSession, TimescaleSession
from worker.tasks import on_job_lost, run_simulation

job_id = sys.argv[1]

def rows():
    ts = TimescaleSession()
    try:
        return {
            table: ts.execute(text(f"SELECT count(*) FROM {table} WHERE job_id = :id"), {"id": job_id}).scalar()
            for table in ("junction_states", "pipe_states", "sink_states")
        }
    finally:
        ts.close()

before = rows()

# the results were committed, then the worker was gone before the record became 'finished'
pg = PostgresSession()
pg.execute(text("UPDATE simulation_jobs SET status = 'started', completed_at = NULL WHERE id = :id"), {"id": job_id})
pg.commit()
pg.close()

# rq notices the lost job, calls this with the one retry the job has, and runs it again
on_job_lost(SimpleNamespace(args=[job_id], retries_left=1), None, None, None, None)
run_simulation(job_id)

print(json.dumps({"before": before, "after": rows()}))
"""


def test_a_rerun_after_a_lost_worker_replaces_the_results_instead_of_adding_to_them(owner, city, worker):
    # A worker lost between storing the results (TimescaleDB) and marking the
    # job finished (PostgreSQL) leaves a job that runs again with its results
    # already stored. Added to instead of replaced, every hour of every
    # component would be there twice.
    job = run_simulation(owner.api, city["id"])
    first = results_of(owner.api, job)

    rows = run_in_worker(worker, RERUN_AFTER_A_LOST_WORKER, job["job_id"])
    assert all(rows["before"].values()), rows
    assert rows["after"] == rows["before"]

    assert wait_for_job(owner.api, job["job_id"])["status"] == "finished"
    second = results_of(owner.api, job)
    for kind in ("junctions", "pipes", "sinks"):
        assert len(second[kind]) == len(first[kind]), kind


RUN_AGAIN = """
import json, sys
from worker.tasks import run_simulation

run_simulation(sys.argv[1])
print(json.dumps({}))
"""


def test_a_finished_simulation_that_rq_runs_again_is_not_recomputed(owner, city, worker):
    # A worker lost after the job was marked finished, but before rq recorded
    # the job as done in Redis, leaves a job that rq runs again although it
    # ended. The task must see that and leave the job and its results alone.
    job = run_simulation(owner.api, city["id"])
    results = results_of(owner.api, job)

    run_in_worker(worker, RUN_AGAIN, job["job_id"])

    # not started again, not finished again: started_at and completed_at are those of the first run
    assert owner.api.get(f"/api/simulation/jobs/{job['job_id']}").json() == job
    assert results_of(owner.api, job) == results


KILL_EVERY_PROCESS_THAT_RUNS_A_JOB = """
import json, os, sys, time
from redis import Redis
from rq.command import send_kill_horse_command
from rq.exceptions import NoSuchJobError
from rq.job import Job, JobStatus

# rq runs a job in a process of its own, next to the worker, and its own
# command kills that process (SIGKILL), as the kernel would. The job's record
# names the worker of the run, and each run of it has its own number of
# retries left. A kill counts once the job has left the run it was sent to:
# the worker's own record of its current job is read apart from the job, and
# can name a run that has already moved on to another worker.
redis = Redis.from_url(os.environ["REDIS_URL"])
job_id, times = sys.argv[1], int(sys.argv[2])
deadline = time.monotonic() + 240

def queued_job():
    # the queue's job has an id of its own, and the system's job as argument;
    # a retry keeps the queue's job
    for key in redis.scan_iter(match="rq:job:*", count=1000):
        key = key.decode()
        if key.count(":") != 2:
            continue
        try:
            found = Job.fetch(key.split(":")[2], connection=redis)
        except NoSuchJobError:
            continue  # the job of an earlier test, expired meanwhile
        if tuple(found.args[:1]) == (job_id,):
            return found

job = None
while job is None and time.monotonic() < deadline:
    job = queued_job() or time.sleep(0.2)

killed = 0
while job is not None and killed < times and time.monotonic() < deadline:
    job.refresh()
    if job.get_status(refresh=False) != JobStatus.STARTED or not job.worker_name:
        time.sleep(0.2)
        continue
    run = job.retries_left
    send_kill_horse_command(redis, job.worker_name)
    sent = time.monotonic()
    while time.monotonic() < deadline:
        time.sleep(0.2)
        job.refresh()
        if job.get_status(refresh=False) != JobStatus.STARTED or job.retries_left != run:
            killed += 1
            break
        if time.monotonic() - sent > 5:
            # the command missed the process, so the same run is still going
            break
print(json.dumps({"killed": killed}))
"""


def test_a_job_whose_process_keeps_dying_ends_as_failed(owner, city, worker):
    # rq runs each job in a process of its own, which can die on its own: a
    # crash in native code, or the kernel killing it for memory. The job then
    # runs once more, and when that process dies too, the job has failed. Its
    # record must say so instead of showing it as running for good.
    job = submit_simulation(owner.api, city["id"], start_date="2026-01-01", end_date="2026-01-30")

    assert run_in_worker(worker, KILL_EVERY_PROCESS_THAT_RUNS_A_JOB, job["job_id"], 2) == {"killed": 2}
    assert wait_for_job(owner.api, job["job_id"])["status"] == "failed"


# --- results -----------------------------------------------------------------


def test_results_cover_every_component_for_every_hour(owner, city, weekday_run):
    results = results_of(owner.api, weekday_run)

    junction_ids = {j["id"] for j in city["junctions"]}
    pipe_ids = {p["id"] for p in city["pipes"]}
    sink_ids = {s["id"] for s in city["sinks"]}

    for kind, rows in results.items():
        assert len({row["time"] for row in rows}) == HOURS_PER_RUN, f"{kind} do not span 24 hours"

    # every stored component has exactly one value per hour
    for kind, key, expected_ids in (
        ("junctions", "junction_id", junction_ids),
        ("pipes", "pipe_id", pipe_ids),
        ("sinks", "sink_id", sink_ids),
    ):
        rows = results[kind]
        assert {row[key] for row in rows} == expected_ids, f"{kind} do not match the city"
        assert len(rows) == HOURS_PER_RUN * len(expected_ids), f"{kind} have missing or doubled rows"


def test_each_run_keeps_its_own_results(owner, weekday_run, weekend_run):
    """Two runs on one city: a later run must not replace or mix into an earlier one."""
    weekday = results_of(owner.api, weekday_run)
    weekend = results_of(owner.api, weekend_run)

    assert len(weekday["junctions"]) == len(weekend["junctions"])
    assert weekday != weekend, "weekday and weekend runs returned the same data"
    # asking again gives the same answer
    assert results_of(owner.api, weekday_run) == weekday


# --- date ranges -------------------------------------------------------------

# Friday to Sunday: one weekday followed by two weekend days.
FRIDAY, SATURDAY, SUNDAY = "2026-03-06", "2026-03-07", "2026-03-08"


@pytest.fixture(scope="module")
def three_day_run(owner, city) -> dict:
    return run_simulation(owner.api, city["id"], start_date=FRIDAY, end_date=SUNDAY, age=25)


def test_wear_carries_over_from_day_to_day(owner, three_day_run):
    """Wear only ever accumulates, including across midnight."""
    last_wear: dict[int, float] = {}
    for row in results_of(owner.api, three_day_run)["pipes"]:  # ordered by time
        assert row["wear"] >= last_wear.get(row["pipe_id"], 0.0)
        last_wear[row["pipe_id"]] = row["wear"]
    assert any(wear > 0 for wear in last_wear.values())


def test_component_ages_stay_below_the_requested_bound(owner, three_day_run):
    results = results_of(owner.api, three_day_run)
    ages = [row["details"]["age"] for kind in results.values() for row in kind]
    assert max(ages) <= 25
    assert min(ages) >= 12  # ages are sampled in the upper half of the bound


def test_random_anomalies_are_injected(owner, city):
    injected = 25
    job = run_simulation(owner.api, city["id"], start_date=FRIDAY, end_date=FRIDAY, random_anomalies=injected)
    results = results_of(owner.api, job)

    last_hour = max(row["time"] for row in results["junctions"])
    anomalous = sum(row["anomaly"] for rows in results.values() for row in rows if row["time"] == last_hour)
    # an anomaly stays on its component, so by the last hour all of them show
    assert anomalous >= injected


# --- the summary of a run ------------------------------------------------------


def test_summary_agrees_with_the_results_it_is_computed_from(owner, city, weekday_run):
    """The summary is aggregated by the database. It must say the same as the rows."""
    results = results_of(owner.api, weekday_run)
    summary = summary_of(owner.api, weekday_run)

    assert summary["job_id"] == weekday_run["job_id"]
    assert summary["city_id"] == city["id"]
    assert summary["params"] == weekday_run["params"]
    assert summary["network"]["junctions"] == len(city["junctions"])
    assert summary["network"]["pipes"] == len(city["pipes"])
    assert summary["network"]["sinks"] == len(city["sinks"])
    assert summary["network"]["buildings"] == len(city["buildings"])
    assert summary["network"]["pipe_length_km"] == pytest.approx(sum(p["length_km"] for p in city["pipes"]))
    assert summary["network"]["junctions_without_supply"] == 0

    hours = summary["hours"]
    assert len(hours) == summary["totals"]["simulated_hours"] == HOURS_PER_RUN
    assert [h["time"] for h in hours] == sorted(h["time"] for h in hours)

    def by_hour(rows, value):
        grouped: dict = {}
        for row in rows:
            grouped.setdefault(row["time"][:13], []).append(value(row))
        return [grouped[hour] for hour in sorted(grouped)]

    pressures = by_hour(results["junctions"], lambda row: row["p_bar"])
    demands = by_hour(results["sinks"], lambda row: row["mdot_kg_per_s"])
    for hour, pressure, demand in zip(hours, pressures, demands):
        assert hour["mean_pressure_bar"] == pytest.approx(sum(pressure) / len(pressure))
        assert hour["min_pressure_bar"] == pytest.approx(min(pressure))
        assert hour["consumption_kg_per_s"] == pytest.approx(sum(demand))

    totals = summary["totals"]
    # every hourly flow lasts an hour; a tonne of water is a cubic metre
    assert totals["water_delivered_m3"] == pytest.approx(sum(sum(d) for d in demands) * 3.6)
    assert totals["water_delivered_m3"] > 0
    assert totals["peak_consumption_kg_per_s"] == pytest.approx(max(sum(d) for d in demands))
    assert totals["min_pressure_bar"] == pytest.approx(min(min(p) for p in pressures))

    last_hour = max(row["time"] for row in results["junctions"])
    bands = summary["wear_bands"]
    for kind in ("junctions", "pipes", "sinks"):
        at_the_end = [row for row in results[kind] if row["time"] == last_hour]
        condition = summary["condition"][kind]
        assert condition["total"] == len(at_the_end)
        assert condition["critical"] == sum(row["wear"] > bands["critical_above"] for row in at_the_end)
        assert condition["warning"] == sum(
            bands["warning_above"] < row["wear"] <= bands["critical_above"] for row in at_the_end
        )
        assert condition["healthy"] + condition["warning"] + condition["critical"] == condition["total"]
        assert condition["anomalous"] == sum(row["anomaly"] > 0 for row in at_the_end)
        assert condition["max_wear"] == pytest.approx(max(row["wear"] for row in at_the_end))

    most_worn = summary["most_worn"]
    assert 0 < len(most_worn) <= 10
    assert [c["wear"] for c in most_worn] == sorted((c["wear"] for c in most_worn), reverse=True)
    assert most_worn[0]["wear"] == pytest.approx(
        max(row["wear"] for kind in results.values() for row in kind if row["time"] == last_hour)
    )


def test_the_longest_allowed_range_is_accepted(owner, city):
    job = submit_simulation(owner.api, city["id"], start_date="2026-01-01", end_date="2026-01-30")
    finished = wait_for_job(owner.api, job["job_id"])
    assert finished["status"] == "finished"
    one_day = owner.api.get(f"/api/simulation/jobs/{job['job_id']}/results", params={"date": "2026-01-30"}).json()
    assert len(one_day["junctions"]) == HOURS_PER_RUN * len(city["junctions"])


# --- who may do what ---------------------------------------------------------


@pytest.mark.parametrize("actor", CAN_VIEW, indirect=True)
def test_runs_are_visible_to_everyone_who_may_see_the_city(actor, city, weekday_run):
    job_id = weekday_run["job_id"]
    assert actor.api.get(f"/api/simulation/jobs/{job_id}").status_code == 200
    assert actor.api.get(f"/api/simulation/jobs/{job_id}/results").status_code == 200
    assert actor.api.get(f"/api/simulation/jobs/{job_id}/summary").status_code == 200
    listed = actor.api.get(f"/api/simulation/jobs?city_id={city['id']}")
    assert listed.status_code == 200
    assert job_id in [job["job_id"] for job in listed.json()]


@pytest.mark.parametrize("actor", CANNOT_VIEW, indirect=True)
def test_runs_look_missing_to_strangers(actor, city, weekday_run):
    job_id = weekday_run["job_id"]
    assert actor.api.get(f"/api/simulation/jobs/{job_id}").status_code == 404
    assert actor.api.get(f"/api/simulation/jobs/{job_id}/results").status_code == 404
    assert actor.api.get(f"/api/simulation/jobs/{job_id}/summary").status_code == 404
    assert actor.api.get(f"/api/simulation/jobs?city_id={city['id']}").status_code == 404


@pytest.mark.parametrize(
    "actor, expected",
    [
        ("admin", 202),
        ("owner", 202),
        ("shared_operator", 403),  # sees the city, but a share is read-only
        ("shared_viewer", 403),
        ("stranger_operator", 404),  # must not learn that the city exists
        ("stranger_viewer", 403),  # viewers are read-only everywhere
    ],
    indirect=["actor"],
)
def test_only_owner_and_admin_run_simulations(actor, expected, city):
    resp = actor.api.post("/api/simulation/jobs/simulate", json={"city_id": city["id"]})
    assert resp.status_code == expected
    if expected == 202:
        assert wait_for_job(actor.api, resp.json()["job_id"])["status"] == "finished"


def test_a_generation_job_is_private_until_its_city_exists(owner, stranger_operator, admin):
    job = owner.api.post("/api/cities/generate", json={"name": unique("private"), "seed": DEFAULT_SEED}).json()
    assert stranger_operator.api.get(f"/api/simulation/jobs/{job['job_id']}").status_code == 404
    assert owner.api.get(f"/api/simulation/jobs/{job['job_id']}").status_code == 200
    assert admin.api.get(f"/api/simulation/jobs/{job['job_id']}").status_code == 200
    assert wait_for_job(owner.api, job["job_id"])["status"] == "finished"
