"""Checks that a simulation survives the loss of the worker computing it.

A worker pod is deleted without warning in the middle of a 30-day run, the
way a crashed process or a failed node would take it away. The job must be
noticed as lost, run again by another worker, and finish with its results.

Reaches the API through GATEWAY_URL (a port-forward) and uses kubectl.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "tests" / "integration"))
from client import Api, generate_city, login  # noqa: E402

NAMESPACE = "simiem"
GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://localhost:18080")
RECOVERY_LIMIT_SECONDS = 300


def kubectl(*args: str) -> str:
    return subprocess.run(["kubectl", "-n", NAMESPACE, *args], check=True, capture_output=True, text=True).stdout.strip()


def fail(message: str) -> None:
    print(f"FAIL  {message}")
    sys.exit(1)


def main() -> None:
    api = login(Api(GATEWAY_URL), os.environ.get("ADMIN_EMAIL", "admin@simiem.local"), os.environ.get("ADMIN_PASSWORD", "admin123")).api
    city = generate_city(api, "resilience")

    # one worker, so it is certain which pod runs the job
    deadline = time.monotonic() + 300
    while len(kubectl("get", "pods", "-l", "app=simulation-worker", "-o", "name").split()) != 1:
        if time.monotonic() > deadline:
            fail("the workers did not settle at one before the test")
        time.sleep(3)
    pod = kubectl("get", "pods", "-l", "app=simulation-worker", "-o", "name")

    resp = api.post("/api/simulation/jobs/simulate", json={"city_id": city["id"], "start_date": "2026-01-01", "end_date": "2026-01-30"})
    assert resp.status_code == 202, resp.text
    job_id = resp.json()["job_id"]

    def status() -> str:
        return api.get(f"/api/simulation/jobs/{job_id}").json()["status"]

    while status() != "started":
        time.sleep(0.3)
    time.sleep(5)
    if status() != "started":
        fail("the job finished before its worker could be taken away, make it longer")

    print(f"--- deleting {pod} without warning while it computes the job")
    kubectl("delete", pod, "--grace-period=0", "--force")

    killed = time.monotonic()
    while True:
        current = status()
        elapsed = time.monotonic() - killed
        if current == "finished":
            break
        if current == "failed":
            fail("the job was marked failed instead of being run again")
        if elapsed > RECOVERY_LIMIT_SECONDS:
            fail(f"the job is still '{current}' {RECOVERY_LIMIT_SECONDS}s after its worker was lost")
        time.sleep(2)

    last_day = api.get(f"/api/simulation/jobs/{job_id}/results", params={"date": "2026-01-30"})
    if last_day.status_code != 200 or len(last_day.json()["junctions"]) != 24 * len(city["junctions"]):
        fail("the recovered job has no complete results")
    print(f"ok    the job was run again and finished {elapsed:.0f}s after its worker was lost, with complete results")


if __name__ == "__main__":
    main()
