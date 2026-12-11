"""Checks that deleting a city also removes its simulation results.

The results live in another database than the city, so nothing cascades to
them; the workers delete them afterwards. Two cases:

1. a city with a finished simulation is deleted
2. a city is deleted while its simulation is still being computed: no result
   may appear afterwards either

Reaches the API through GATEWAY_URL (a port-forward) and counts rows in the
results database with kubectl.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "tests" / "integration"))
from client import Api, generate_city, login, run_simulation  # noqa: E402

NAMESPACE = "simiem"
GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://localhost:18080")
CLEANUP_LIMIT_SECONDS = 180


def result_rows(job_id: str) -> int:
    sql = " + ".join(f"(SELECT count(*) FROM {table} WHERE job_id = '{job_id}')" for table in ("junction_states", "pipe_states", "sink_states"))
    out = subprocess.run(
        ["kubectl", "-n", NAMESPACE, "exec", "statefulset/timescaledb", "--", "psql", "-U", "postgres", "-d", "timeseries", "-Atc", f"SELECT {sql}"],
        check=True, capture_output=True, text=True,
    )
    return int(out.stdout.strip())


def fail(message: str) -> None:
    print(f"FAIL  {message}")
    sys.exit(1)


def wait_until_gone(job_id: str, what: str) -> None:
    started = time.monotonic()
    while result_rows(job_id) > 0:
        if time.monotonic() - started > CLEANUP_LIMIT_SECONDS:
            fail(f"{what}: {result_rows(job_id)} result rows are still stored {CLEANUP_LIMIT_SECONDS}s later")
        time.sleep(5)
    print(f"ok    {what}: its results were deleted within {time.monotonic() - started:.0f}s")


def main() -> None:
    api = login(Api(GATEWAY_URL), os.environ.get("ADMIN_EMAIL", "admin@simiem.local"), os.environ.get("ADMIN_PASSWORD", "admin123")).api

    # 1. a finished simulation
    city = generate_city(api, "cleanup")
    job = run_simulation(api, city["id"], start_date="2026-01-01", end_date="2026-01-03")
    stored = result_rows(job["job_id"])
    if stored == 0:
        fail("the simulation stored no results, nothing to check")
    assert api.delete(f"/api/cities/{city['id']}").status_code == 200
    wait_until_gone(job["job_id"], f"a city with a finished simulation ({stored} result rows) was deleted")

    # 2. a simulation that is still running when its city goes
    city = generate_city(api, "cleanup")
    submitted = api.post("/api/simulation/jobs/simulate", json={"city_id": city["id"], "start_date": "2026-01-01", "end_date": "2026-01-30"})
    assert submitted.status_code == 202, submitted.text
    job_id = submitted.json()["job_id"]
    while api.get(f"/api/simulation/jobs/{job_id}").json()["status"] != "started":
        time.sleep(0.3)
    time.sleep(3)
    assert api.delete(f"/api/cities/{city['id']}").status_code == 200
    # long enough for the worker to finish computing and for a cleanup round
    time.sleep(90)
    left = result_rows(job_id)
    if left:
        fail(f"a city was deleted while its simulation ran: {left} result rows appeared afterwards and stay")
    print("ok    a city was deleted while its simulation ran: no results were stored for it")


if __name__ == "__main__":
    main()
