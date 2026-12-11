"""Removes simulation results that no longer belong to anything.

Results are stored in TimescaleDB, the jobs they belong to in PostgreSQL. A
delete in one database cannot cascade into the other, so results are removed
in a second step: PostgreSQL writes every deleted simulation job into the
deleted_simulation_jobs table, in the transaction that deletes it, and
purge_deleted_results() reads that list, deletes the results, and crosses the
jobs off. Workers call it from their periodic maintenance.
"""

from __future__ import annotations

from sqlalchemy import text

from db import PostgresSession, TimescaleSession

STATE_TABLES = ("junction_states", "pipe_states", "sink_states")
# A month of one city is a few hundred thousand rows, so few jobs per transaction.
JOBS_PER_BATCH = 10


def _delete_results(ts, job_ids: list[str]) -> int:
    deleted = 0
    for table in STATE_TABLES:
        result = ts.execute(text(f"DELETE FROM {table} WHERE job_id = ANY(CAST(:ids AS uuid[]))"), {"ids": job_ids})
        deleted += result.rowcount
    return deleted


def purge_deleted_results() -> tuple[int, int]:
    """Delete the results of jobs that were deleted. Returns (jobs, rows).

    Safe to run from several workers at once: each takes its own jobs from the
    list (SKIP LOCKED). A job is only crossed off after its results are gone,
    and deleting results that are already gone does nothing, so a failure at
    any point is repaired by the next run.
    """
    jobs = rows = 0
    pg, ts = PostgresSession(), TimescaleSession()
    try:
        while True:
            job_ids = [
                str(row[0])
                for row in pg.execute(
                    text("SELECT job_id FROM deleted_simulation_jobs ORDER BY deleted_at LIMIT :limit FOR UPDATE SKIP LOCKED"),
                    {"limit": JOBS_PER_BATCH},
                )
            ]
            if not job_ids:
                pg.rollback()
                return jobs, rows
            rows += _delete_results(ts, job_ids)
            ts.commit()
            pg.execute(text("DELETE FROM deleted_simulation_jobs WHERE job_id = ANY(CAST(:ids AS uuid[]))"), {"ids": job_ids})
            pg.commit()
            jobs += len(job_ids)
    finally:
        pg.close()
        ts.close()

