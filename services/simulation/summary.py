"""A finished simulation in figures: what happened hour by hour, the condition
of the network at the end, and which components became anomalous.

A run is one row per component and hour (a month on a large city is millions
of rows), so everything here is aggregated by the database and nothing is
loaded row by row. Every query reads the rows of one job through the
(job_id, time) index.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from models import SimulationJob

# Wear is a percentage. These are the bands the views use for it everywhere.
WEAR_WARNING_ABOVE = 60.0
WEAR_CRITICAL_ABOVE = 80.0

MOST_WORN_PER_KIND = 10
# A run can carry a thousand injected anomalies on top of its own; the list
# stops here and `total` says how many there are.
MAX_LISTED_ANOMALIES = 500

# kind -> (table, id column). Fixed names, never taken from a request.
_KINDS = {
    "junction": ("junction_states", "junction_id"),
    "pipe": ("pipe_states", "pipe_id"),
    "sink": ("sink_states", "sink_id"),
}


def _utc(moment: datetime) -> str:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).isoformat()


def _hours(ts: Session, job_id) -> list[dict[str, Any]]:
    """One entry per simulated hour, in order."""
    by_time: dict[datetime, dict[str, Any]] = {}

    def hour(moment: datetime) -> dict[str, Any]:
        return by_time.setdefault(
            moment,
            {
                "time": _utc(moment),
                "mean_pressure_bar": None,
                "min_pressure_bar": None,
                "consumption_kg_per_s": 0.0,
                "anomalous_components": 0,
                "junctions_without_supply": 0,
            },
        )

    for row in ts.execute(
        text(
            # A generated network can have a part that no pipe connects to the
            # water source. The simulator reports no pressure there (0 bar).
            # Those junctions are counted, and left out of the pressure
            # figures, which would otherwise describe the gap and not the
            # network.
            "SELECT time,"
            " avg(p_bar) FILTER (WHERE p_bar > 0) AS mean_p, min(p_bar) FILTER (WHERE p_bar > 0) AS min_p,"
            " count(*) FILTER (WHERE p_bar IS NULL OR p_bar <= 0) AS without_supply,"
            " count(*) FILTER (WHERE anomaly > 0) AS anomalous"
            " FROM junction_states WHERE job_id = :job GROUP BY time"
        ),
        {"job": job_id},
    ):
        entry = hour(row.time)
        entry["mean_pressure_bar"] = row.mean_p
        entry["min_pressure_bar"] = row.min_p
        entry["junctions_without_supply"] = row.without_supply
        entry["anomalous_components"] += row.anomalous

    for row in ts.execute(
        text(
            "SELECT time, coalesce(sum(mdot_kg_per_s), 0) AS consumption,"
            " count(*) FILTER (WHERE anomaly > 0) AS anomalous"
            " FROM sink_states WHERE job_id = :job GROUP BY time"
        ),
        {"job": job_id},
    ):
        entry = hour(row.time)
        entry["consumption_kg_per_s"] = row.consumption
        entry["anomalous_components"] += row.anomalous

    for row in ts.execute(
        text(
            "SELECT time, count(*) FILTER (WHERE anomaly > 0) AS anomalous"
            " FROM pipe_states WHERE job_id = :job GROUP BY time"
        ),
        {"job": job_id},
    ):
        hour(row.time)["anomalous_components"] += row.anomalous

    return [by_time[moment] for moment in sorted(by_time)]


def _condition(ts: Session, job_id, table: str) -> dict[str, Any]:
    """Wear of one kind of component at the last simulated hour."""
    row = ts.execute(
        text(
            f"SELECT count(*) AS total,"
            f" count(*) FILTER (WHERE wear > :critical) AS critical,"
            f" count(*) FILTER (WHERE wear > :warning AND wear <= :critical) AS warning,"
            f" avg(wear) AS mean_wear, max(wear) AS max_wear,"
            f" count(*) FILTER (WHERE anomaly > 0) AS anomalous"
            f" FROM {table}"
            f" WHERE job_id = :job AND time = (SELECT max(time) FROM {table} WHERE job_id = :job)"
        ),
        {"job": job_id, "warning": WEAR_WARNING_ABOVE, "critical": WEAR_CRITICAL_ABOVE},
    ).one()
    return {
        "total": row.total,
        "healthy": row.total - row.warning - row.critical,
        "warning": row.warning,
        "critical": row.critical,
        "anomalous": row.anomalous,
        "mean_wear": row.mean_wear,
        "max_wear": row.max_wear,
    }


def _most_worn(ts: Session, job_id, kind: str) -> list[dict[str, Any]]:
    table, id_column = _KINDS[kind]
    rows = ts.execute(
        text(
            f"SELECT {id_column} AS id, wear, anomaly, (details->>'age')::float AS age"
            f" FROM {table}"
            f" WHERE job_id = :job AND time = (SELECT max(time) FROM {table} WHERE job_id = :job)"
            f" AND wear IS NOT NULL"
            f" ORDER BY wear DESC, {id_column} LIMIT :limit"
        ),
        {"job": job_id, "limit": MOST_WORN_PER_KIND},
    )
    return [
        {"kind": kind, "id": row.id, "wear": row.wear, "age": row.age, "anomalous": bool(row.anomaly)}
        for row in rows
    ]


def _anomalies(ts: Session, job_id, kind: str) -> list[dict[str, Any]]:
    """Every component of one kind that became anomalous, with the hour it
    happened. An anomaly stays on its component, so the first anomalous row
    of a component is the moment it appeared."""
    table, id_column = _KINDS[kind]
    rows = ts.execute(
        text(
            f"SELECT DISTINCT ON ({id_column}) {id_column} AS id, time, wear, (details->>'age')::float AS age"
            f" FROM {table} WHERE job_id = :job AND anomaly > 0"
            f" ORDER BY {id_column}, time"
        ),
        {"job": job_id},
    )
    return [{"kind": kind, "id": row.id, "time": row.time, "wear": row.wear, "age": row.age} for row in rows]


def summarise(pg: Session, ts: Session, job: SimulationJob) -> dict[str, Any]:
    hours = _hours(ts, job.id)
    condition = {f"{kind}s": _condition(ts, job.id, table) for kind, (table, _) in _KINDS.items()}

    anomalies = [anomaly for kind in _KINDS for anomaly in _anomalies(ts, job.id, kind)]
    anomalies.sort(key=lambda anomaly: (anomaly["time"], anomaly["kind"], anomaly["id"]))
    by_kind = {f"{kind}s": sum(1 for anomaly in anomalies if anomaly["kind"] == kind) for kind in _KINDS}

    most_worn = [component for kind in _KINDS for component in _most_worn(ts, job.id, kind)]
    most_worn.sort(key=lambda component: -component["wear"])

    network = pg.execute(
        text(
            "SELECT (SELECT count(*) FROM buildings WHERE city_id = :city) AS buildings,"
            " (SELECT coalesce(sum(length_km), 0) FROM pipes WHERE city_id = :city) AS pipe_length_km"
        ),
        {"city": job.city_id},
    ).one()

    pressures = [h["mean_pressure_bar"] for h in hours if h["mean_pressure_bar"] is not None]
    peak = max(hours, key=lambda h: h["consumption_kg_per_s"], default=None)

    return {
        "job_id": str(job.id),
        "city_id": job.city_id,
        "params": job.params or {},
        "started_at": job.started_at,
        "completed_at": job.completed_at,
        "wear_bands": {"warning_above": WEAR_WARNING_ABOVE, "critical_above": WEAR_CRITICAL_ABOVE},
        "network": {
            "junctions": condition["junctions"]["total"],
            "pipes": condition["pipes"]["total"],
            "sinks": condition["sinks"]["total"],
            "buildings": network.buildings,
            "pipe_length_km": network.pipe_length_km,
            "junctions_without_supply": max((h["junctions_without_supply"] for h in hours), default=0),
        },
        "totals": {
            "simulated_hours": len(hours),
            # every entry is the flow of one hour: kg/s over 3600 s, a tonne of water is a cubic metre
            "water_delivered_m3": sum(h["consumption_kg_per_s"] for h in hours) * 3600 / 1000,
            "mean_pressure_bar": sum(pressures) / len(pressures) if pressures else None,
            "min_pressure_bar": min((h["min_pressure_bar"] for h in hours if h["min_pressure_bar"] is not None), default=None),
            "peak_consumption_kg_per_s": peak["consumption_kg_per_s"] if peak else None,
            "peak_consumption_time": peak["time"] if peak else None,
        },
        "condition": condition,
        "hours": [{key: value for key, value in h.items() if key != "junctions_without_supply"} for h in hours],
        "anomalies": {
            "total": len(anomalies),
            **by_kind,
            "listed": [{**anomaly, "time": _utc(anomaly["time"])} for anomaly in anomalies[:MAX_LISTED_ANOMALIES]],
        },
        "most_worn": most_worn[:MOST_WORN_PER_KIND],
    }
