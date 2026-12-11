"""rq task functions for simulation and city generation."""

import math
import os
import random
import sys
import traceback
import uuid
from collections import defaultdict, deque
from datetime import date, datetime, timedelta, timezone

# Ensure the service root is on the path when running as an rq worker
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import delete, insert, text

from db import PostgresSession, TimescaleSession
from models import (
    Building as BuildingModel,
    City,
    Junction,
    JunctionState,
    Pipe,
    PipeState,
    Road,
    Sink,
    SinkState,
    SimulationJob,
)
from buildings_consumption_simulator.building_connector import BuildingConnector
from buildings_consumption_simulator.pipeline_simulator import PipelineSimulator


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _has_ended(pg, job_id: str) -> bool:
    """True when the job is gone or already ended, so its task must not run.

    rq can run a job again after it ended: the worker may be lost after the
    task's last commit but before rq recorded the job as done in Redis. A
    legitimate re-run always finds the record 'queued', because on_job_lost
    puts it back there, so a final or missing record means nothing is left
    to do.
    """
    record = pg.query(SimulationJob.status).filter(SimulationJob.id == job_id).first()
    pg.rollback()
    if record is None or record.status in ("finished", "failed"):
        print(f"job {job_id} is {'gone' if record is None else record.status}, it is not run again", flush=True)
        return True
    return False


def _mark_started(pg, job_id: str, counts_hours: bool = False) -> SimulationJob:
    job = pg.query(SimulationJob).filter(SimulationJob.id == job_id).first()
    job.status = "started"
    job.started_at = datetime.now(tz=timezone.utc).replace(tzinfo=None)
    if counts_hours:
        # a run again after a lost worker starts counting from the beginning
        job.hours_done = 0
    pg.commit()
    return job


class _HourCounter:
    """Stores how many hours a simulation has computed, as it goes.

    The run's own transactions stay open until its results are stored, so
    the count is written by a session of its own, one short commit per hour:
    that is what lets the page show how far a run has got. The count is only
    shown, so a failure to store it is printed and does not stop the run.
    """

    def __init__(self, job_id: uuid.UUID):
        self.job_id = job_id
        self.done = 0
        self.session = PostgresSession()

    def hour_done(self, _hour: int) -> None:
        self.done += 1
        try:
            self.session.execute(
                text("UPDATE simulation_jobs SET hours_done = :done WHERE id = :id"),
                {"done": self.done, "id": self.job_id},
            )
            self.session.commit()
        except Exception as error:  # noqa: BLE001 - progress is never worth a failed run
            self.session.rollback()
            print(f"job {self.job_id}: could not store the progress: {error}", flush=True)

    def close(self) -> None:
        self.session.close()


def _finish(job: SimulationJob, city_id: int | None = None) -> None:
    """Sets the job finished, to be stored by the caller's next commit."""
    job.status = "finished"
    job.completed_at = datetime.now(tz=timezone.utc).replace(tzinfo=None)
    if city_id is not None:
        job.city_id = city_id


def _mark_finished(pg, job: SimulationJob) -> None:
    _finish(job)
    pg.commit()


def _mark_failed(pg, job: SimulationJob, error: str) -> None:
    job.status = "failed"
    job.completed_at = datetime.now(tz=timezone.utc).replace(tzinfo=None)
    job.error = error
    pg.commit()


def on_job_lost(job, connection, type, value, traceback) -> None:
    """Keeps the job record truthful when a job ends without its task's say.

    The tasks below handle their own errors and always leave the record in a
    final state. What they cannot handle is their worker disappearing (a
    killed pod, a lost node). The queue notices that a little later, calls
    this, and re-queues the job once. The record follows: back to 'queued' if
    the job will run again, 'failed' if it will not.

    A record that is already final is left alone: the job ended, and only rq
    did not hear of it. The tasks skip such a job when it runs again, so a
    re-run only ever does work for a job that was 'queued'. What the re-run
    does with what the lost worker left behind is up to the task:
    run_simulation replaces earlier results, and run_generation has nothing
    to clear, because it stores the city and finishes the job at once.
    """
    job_id = job.args[0]
    pg = PostgresSession()
    try:
        record = pg.query(SimulationJob).filter(SimulationJob.id == job_id).first()
        if record is None or record.status in ("finished", "failed"):
            return
        if job.retries_left and job.retries_left > 0:
            record.status = "queued"
            record.started_at = None
            pg.commit()
        else:
            _mark_failed(pg, record, f"The worker running this job was lost ({getattr(type, '__name__', type)}).")
    finally:
        pg.close()


# ---------------------------------------------------------------------------
# run_simulation
# ---------------------------------------------------------------------------

# Simulator fields that are stored in typed columns, or that describe the
# network rather than its state (those come from the city).
_NOT_DETAILS = {
    "id", "time_hour", "wear", "anomaly",
    "coordinates", "height_m", "is_source", "p_bar_max", "from_junction", "to_junction",
    "pn_bar", "v_mean_m_per_s", "p_from_bar", "p_to_bar", "mdot_from_kg_per_s", "mdot_kg_per_s",
}


def _plain(value):
    """A JSON-safe copy of a simulator value (numpy scalars, NaN)."""
    if value is None or isinstance(value, (bool, str)):
        return value
    if hasattr(value, "item"):  # numpy scalar
        value = value.item()
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def _details(component: dict) -> dict:
    return {key: _plain(value) for key, value in component.items() if key not in _NOT_DETAILS}


def _day_type(day: date, forced: str | None) -> str:
    if forced:
        return forced
    return "weekend" if day.weekday() >= 5 else "weekday"


def _spread_anomalies(count: int, days: int) -> dict:
    """Place `count` anomalies at random hours of the range: (day index, hour) -> count."""
    plan: dict = defaultdict(int)
    for _ in range(count):
        plan[(random.randrange(days), random.randrange(24))] += 1
    return plan


def _component_id_maps(pg, city_id: int, simulator: PipelineSimulator) -> tuple[dict, dict, dict]:
    """Match the simulator's in-memory network to the stored one.

    The simulator rebuilds the network from the city's roads and buildings and
    names components on its own, so its names are mapped to database ids by
    position: junctions by coordinate, pipes by their two junctions, sinks by
    their junction.
    """
    junc_rows = pg.query(Junction).filter(Junction.city_id == city_id).order_by(Junction.id).all()
    pipe_rows = pg.query(Pipe).filter(Pipe.city_id == city_id).order_by(Pipe.id).all()
    sink_rows = pg.query(Sink).filter(Sink.city_id == city_id).order_by(Sink.id).all()

    coord_to_junc_pg = {(j.coordinate_x, j.coordinate_y): j.id for j in junc_rows}
    junc_index_to_coord = {idx: coord for coord, idx in simulator.junctions_dict.items()}

    def stored_junction(pp_index) -> int | None:
        coord = junc_index_to_coord.get(int(pp_index))
        return coord_to_junc_pg.get(coord) if coord else None

    junction_ids: dict = {}
    for pp_idx, row in simulator.net.junction.iterrows():
        pg_id = stored_junction(pp_idx)
        if pg_id:
            junction_ids[row["name"]] = pg_id

    # Two pipes can connect the same pair of junctions, so each pair maps to
    # a queue of stored pipes and every simulated pipe takes its own one.
    pair_to_pipe_pg: dict = defaultdict(deque)
    for p in pipe_rows:
        pair_to_pipe_pg[(p.from_junction, p.to_junction)].append(p.id)
    pipe_ids: dict = {}
    for _, row in simulator.net.pipe.iterrows():
        candidates = pair_to_pipe_pg.get((stored_junction(row["from_junction"]), stored_junction(row["to_junction"])))
        if candidates:
            pipe_ids[row["name"]] = candidates.popleft()

    # Same for sinks: two buildings can connect at one junction.
    junc_pg_to_sink_pg: dict = defaultdict(deque)
    for s in sink_rows:
        junc_pg_to_sink_pg[s.junction_id].append(s.id)
    sink_ids: dict = {}
    # a city without buildings has no sinks, and then the network has no sink table at all
    if "sink" in simulator.net:
        for _, row in simulator.net.sink.iterrows():
            candidates = junc_pg_to_sink_pg.get(stored_junction(row["junction"]))
            if candidates:
                sink_ids[row["name"]] = candidates.popleft()

    return junction_ids, pipe_ids, sink_ids


def run_simulation(job_id: str) -> None:
    """Simulate every day of the job's date range, hour by hour.

    One simulator runs through the whole range, so wear and anomalies carry
    over from day to day. Results are written per day and committed once at
    the end: a failed run leaves no partial results behind.

    A re-run replaces the results of an earlier, interrupted run. A worker
    lost after the results were committed but before the job was marked
    finished leaves a job that rq runs again with its results already stored.
    Those are deleted in the same transaction that stores the new ones, so a
    reader sees either the earlier results or the new ones, never none and
    never both. A job that already finished or failed is not run again.
    """
    pg = PostgresSession()
    ts = TimescaleSession()
    counter = None
    try:
        if _has_ended(pg, job_id):
            return
        job = _mark_started(pg, job_id, counts_hours=True)
        city_id = job.city_id
        params = job.params or {}
        job_uuid = uuid.UUID(str(job_id))
        counter = _HourCounter(job_uuid)

        start = date.fromisoformat(params["start_date"])
        end = date.fromisoformat(params["end_date"])
        days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
        anomaly_plan = _spread_anomalies(int(params.get("random_anomalies") or 0), len(days))

        # Load roads and buildings from PostgreSQL
        road_rows = pg.query(Road).filter(Road.city_id == city_id).order_by(Road.id).all()
        building_rows = pg.query(BuildingModel).filter(BuildingModel.city_id == city_id).order_by(BuildingModel.id).all()

        roads = [
            {
                "start": [r.start_x, r.start_y],
                "end": [r.end_x, r.end_y],
                "start_height": r.start_height,
                "end_height": r.end_height,
                "road_type": r.road_type,
                "width": r.width,
            }
            for r in road_rows
        ]

        buildings = [
            {
                "center": [b.center_x, b.center_y],
                "width": b.width,
                "height": b.height,
                "angle": b.angle,
                "building_type": b.building_type,
                "area": b.area,
                # a building without a connection point has no sink
                **({"connection": [b.connection_x, b.connection_y]} if b.connection_x is not None else {}),
            }
            for b in building_rows
        ]

        # The stored roads are already split at the building connections
        # (generation did that), so the network is rebuilt from them as they
        # are. Connecting the buildings again would split every road a second
        # time and add a zero-length pipe from a junction to itself per building.
        #
        # db_session=None so we don't duplicate network elements
        # that were already persisted during city generation.
        simulator = PipelineSimulator(
            city_id=city_id,
            roads=roads,
            buildings=buildings,
            day_type=_day_type(days[0], params.get("day_type")),
            age=int(params.get("age") or 10),
            db_session=None,
        )

        id_maps = None
        for day_index, day in enumerate(days):
            simulator.set_day_type(_day_type(day, params.get("day_type")))
            results_by_hour = simulator.simulate(
                random_anomalies_by_hour={
                    hour: count for (index, hour), count in anomaly_plan.items() if index == day_index
                },
                on_hour=counter.hour_done,
            )
            if id_maps is None:
                # the network exists only after the first simulated day
                id_maps = _component_id_maps(pg, city_id, simulator)
            junction_ids, pipe_ids, sink_ids = id_maps

            junction_states, pipe_states, sink_states = [], [], []
            for hour, hour_data in results_by_hour.items():
                ts_hour = datetime(day.year, day.month, day.day, int(hour), tzinfo=timezone.utc)
                common = {"job_id": job_uuid, "time": ts_hour, "city_id": city_id}

                for j in hour_data["junctions"]:
                    if j["id"] in junction_ids:
                        junction_states.append({
                            **common,
                            "junction_id": junction_ids[j["id"]],
                            "p_bar": _plain(j.get("pn_bar")),
                            "wear": _plain(j.get("wear")),
                            "anomaly": int(j.get("anomaly") or 0),
                            "details": _details(j),
                        })

                for p in hour_data["pipes"]:
                    if p["id"] in pipe_ids:
                        pipe_states.append({
                            **common,
                            "pipe_id": pipe_ids[p["id"]],
                            "v_mean_m_per_s": _plain(p.get("v_mean_m_per_s")),
                            "p_from_bar": _plain(p.get("p_from_bar")),
                            "p_to_bar": _plain(p.get("p_to_bar")),
                            "mdot_kg_per_s": _plain(p.get("mdot_from_kg_per_s")),
                            "wear": _plain(p.get("wear")),
                            "anomaly": int(p.get("anomaly") or 0),
                            "details": _details(p),
                        })

                for s in hour_data["sinks"]:
                    if s["id"] in sink_ids:
                        sink_states.append({
                            **common,
                            "sink_id": sink_ids[s["id"]],
                            "mdot_kg_per_s": _plain(s.get("mdot_kg_per_s")),
                            "wear": _plain(s.get("wear")),
                            "anomaly": int(s.get("anomaly") or 0),
                            "details": _details(s),
                        })

            if day_index == 0:
                # Results of an earlier run of this job go, in the transaction
                # that stores these. Done here rather than before the first
                # day is computed, so the transaction does not stay open for it.
                for model in (JunctionState, PipeState, SinkState):
                    ts.execute(delete(model).where(model.job_id == job_uuid))

            for model, rows in ((JunctionState, junction_states), (PipeState, pipe_states), (SinkState, sink_states)):
                if rows:
                    ts.execute(insert(model), rows)

        # The job may have been deleted while it was being computed (its city
        # was deleted). Results stored now would belong to nothing and never
        # be cleaned up, so they are only stored if the job is still there.
        # The row is locked first: a delete arriving at this moment waits
        # until the results are in, and then removes them like any other.
        still_exists = pg.execute(
            text("SELECT 1 FROM simulation_jobs WHERE id = :id FOR UPDATE"), {"id": job_uuid}
        ).first()
        if not still_exists:
            ts.rollback()
            pg.rollback()
            print(f"job {job_id} was deleted while it ran, its results are discarded", flush=True)
            return

        # Removes any earlier results of this job and stores these, at once.
        # The record is marked finished after that, in the other database: a
        # worker lost in between leaves a job that runs again, and the re-run
        # replaces these results instead of adding to them.
        ts.commit()
        _mark_finished(pg, job)

    except Exception:
        error_text = traceback.format_exc()
        print(error_text, flush=True)
        try:
            ts.rollback()
            pg.rollback()
            job = pg.query(SimulationJob).filter(SimulationJob.id == job_id).first()
            if job:
                _mark_failed(pg, job, error_text)
        except Exception:
            pass
    finally:
        if counter is not None:
            counter.close()
        ts.close()
        pg.close()


# ---------------------------------------------------------------------------
# run_generation
# ---------------------------------------------------------------------------

def _corners_json(corners):
    """Building outline as plain [[x, y], ...] for the JSONB column, or None."""
    if corners is None or len(corners) == 0:
        return None
    return [[float(x), float(y)] for x, y in corners]


def run_generation(job_id: str, params: dict) -> None:
    """Generate a city with its roads, buildings and water network.

    The city and the job's 'finished' status, which points at the city, are
    stored by one commit: either both are there or neither is. A worker lost
    at any moment therefore leaves either a finished job with its city, or a
    job that runs again from scratch with no city in the way of its name. A
    job that already finished or failed is not run again.
    """
    pg = PostgresSession()
    try:
        if _has_ended(pg, job_id):
            return
        job = _mark_started(pg, job_id)

        # Import generator here to avoid heavy imports at module level
        from procedural_city_generator.citygen.generator import CityGenerator

        name = params["name"]
        template = params.get("template", "default")
        seed = params.get("seed")
        width = params.get("width", 1000)
        height = params.get("height", 1000)
        owner_id = params.get("owner_id")

        # Generate city road network
        generator = CityGenerator(map_size=(width, height), seed=seed, template=template)
        road_network = generator.generate()

        # Persist city
        city = City(
            name=name,
            template=template,
            # the generator picks a seed when none is given; keep the one it used
            seed=generator.seed,
            width=width,
            height=height,
            owner_id=owner_id,
        )
        pg.add(city)
        pg.flush()  # get city.id without full commit
        city_id = city.id

        # Convert RoadSegment objects to dicts and persist roads
        # Cast all coords to plain float — generator returns np.float64 which
        # SQLAlchemy passes verbatim and PostgreSQL misinterprets as schema names.
        roads = []
        road_rows = []
        for seg in road_network:
            d = seg.to_dict() if hasattr(seg, "to_dict") else seg
            start_h = float(getattr(seg, "start_height", 50.0) if hasattr(seg, "start_height") else d.get("start_height", 50.0))
            end_h = float(getattr(seg, "end_height", 50.0) if hasattr(seg, "end_height") else d.get("end_height", 50.0))
            raw_start = seg.start if hasattr(seg, "start") else d["start"]
            raw_end = seg.end if hasattr(seg, "end") else d["end"]
            road_dict = {
                "start": [float(raw_start[0]), float(raw_start[1])],
                "end": [float(raw_end[0]), float(raw_end[1])],
                "start_height": start_h,
                "end_height": end_h,
                "road_type": d.get("pipe_type", "normal"),
                "width": 1.0,
            }
            roads.append(road_dict)
            road_rows.append(
                Road(
                    city_id=city_id,
                    start_x=road_dict["start"][0],
                    start_y=road_dict["start"][1],
                    end_x=road_dict["end"][0],
                    end_y=road_dict["end"][1],
                    start_height=road_dict["start_height"],
                    end_height=road_dict["end_height"],
                    road_type=road_dict["road_type"],
                    width=road_dict["width"],
                )
            )

        pg.add_all(road_rows)
        pg.flush()

        # Persist buildings
        buildings_raw = [b.to_dict() if hasattr(b, "to_dict") else b for b in generator.buildings]
        building_rows = []
        for b in buildings_raw:
            center = b["center"]
            building_rows.append(
                BuildingModel(
                    city_id=city_id,
                    center_x=float(center[0]),
                    center_y=float(center[1]),
                    width=float(b.get("width", 10.0)),
                    height=float(b.get("height", 10.0)),
                    angle=float(b.get("angle", 0.0)),
                    building_type=b.get("building_type", "residential"),
                    # Exact outline; without it clients fall back to a rectangle
                    corners=_corners_json(b.get("corners")),
                )
            )

        pg.add_all(building_rows)
        pg.flush()

        # Carry the database id on each building so its sink can be linked to it
        for b, row in zip(buildings_raw, building_rows):
            b["db_id"] = row.id

        # Run BuildingConnector to compute connections and split roads
        buildings_with_conn, split_roads = BuildingConnector(roads, buildings_raw).process()

        # Update building connection points in DB
        for i, b_dict in enumerate(buildings_with_conn):
            conn = b_dict.get("connection")
            if conn and i < len(building_rows):
                building_rows[i].connection_x = float(conn[0])
                building_rows[i].connection_y = float(conn[1])

        # Replace road rows with split road rows
        # Delete old roads for this city, re-insert split ones
        pg.query(Road).filter(Road.city_id == city_id).delete()
        split_road_rows = []
        for r in split_roads:
            split_road_rows.append(
                Road(
                    city_id=city_id,
                    start_x=float(r["start"][0]),
                    start_y=float(r["start"][1]),
                    end_x=float(r["end"][0]),
                    end_y=float(r["end"][1]),
                    start_height=float(r.get("start_height", 50.0)),
                    end_height=float(r.get("end_height", 50.0)),
                    road_type=r.get("road_type", "normal"),
                    width=float(r.get("width", 1.0)),
                )
            )
        pg.add_all(split_road_rows)
        pg.flush()

        # Create pipeline network elements (junctions, pipes, sinks) via PipelineSimulator
        simulator = PipelineSimulator(
            city_id=city_id,
            roads=split_roads,
            buildings=buildings_with_conn,
            db_session=pg,
        )

        # Every building gets a floor area, drawn the way the simulator
        # draws one. It is stored, so every simulation of the city works with
        # the same buildings, and the owner can change it.
        for row in building_rows:
            row.area = round(simulator.typical_area(row.building_type), 1)
        simulator.create_junctions_and_pipes()
        simulator.add_external_grid()
        simulator.create_building_sinks()

        # The city and the finished job, in one transaction
        _finish(job, city_id=city_id)
        pg.commit()

    except Exception:
        error_text = traceback.format_exc()
        print(error_text, flush=True)
        try:
            pg.rollback()
            job = pg.query(SimulationJob).filter(SimulationJob.id == job_id).first()
            if job:
                _mark_failed(pg, job, error_text)
        except Exception:
            pass
    finally:
        pg.close()
