"""Checks that the deployment scales with its load, and shows how.

1. Every request-serving service has an autoscaler that receives CPU figures.
2. A burst of long simulations makes the number of workers grow, every job
   finishes, and the workers shrink back to the minimum afterwards. On the
   way down no worker is taken away from work that still needs it, and every
   removed worker really stops.

Prints a timeline of waiting jobs, running jobs and workers, which is also
the raw material for the scaling charts.

Reaches the API through GATEWAY_URL (a port-forward) and reads the cluster
with kubectl. Environment: JOBS (default 8), DAYS per job (default 30).
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "tests" / "integration"))
from client import Api, generate_city, login  # noqa: E402

NAMESPACE = "simiem"
GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://localhost:18080")
JOBS = int(os.environ.get("JOBS", "8"))
DAYS = int(os.environ.get("DAYS", "30"))
SERVICES = ["gateway", "auth", "city", "simulation", "frontend"]


def kubectl(*args: str) -> dict:
    out = subprocess.run(["kubectl", "-n", NAMESPACE, *args, "-o", "json"], check=True, capture_output=True, text=True)
    return json.loads(out.stdout)


def fail(message: str) -> None:
    print(f"FAIL  {message}")
    sys.exit(1)


def check_service_autoscalers() -> None:
    """An autoscaler without figures cannot decide anything. Right after a
    deploy the first figures take a minute to arrive."""
    deadline = time.monotonic() + 240
    while True:
        missing = []
        for name in SERVICES:
            hpa = kubectl("get", "hpa", name)
            metrics = hpa.get("status", {}).get("currentMetrics") or []
            known = any(m.get("resource", {}).get("current", {}).get("averageUtilization") is not None for m in metrics)
            if not known:
                missing.append(name)
        if not missing:
            break
        if time.monotonic() > deadline:
            fail(f"no CPU figures reached the autoscalers of: {', '.join(missing)}")
        time.sleep(5)
    for name in SERVICES:
        hpa = kubectl("get", "hpa", name)
        cpu = hpa["status"]["currentMetrics"][0]["resource"]["current"]["averageUtilization"]
        spec = hpa["spec"]
        print(f"ok    {name}: CPU {cpu}% of its request, target {spec['metrics'][0]['resource']['target']['averageUtilization']}%, "
              f"{spec['minReplicas']}-{spec['maxReplicas']} replicas")


def workers() -> tuple[int, int]:
    status = kubectl("get", "deployment", "simulation-worker").get("status", {})
    return status.get("replicas", 0), status.get("readyReplicas", 0)


def worker_pods() -> int:
    """Every worker pod that still exists, also those told to stop."""
    return len(kubectl("get", "pods", "-l", "app=simulation-worker")["items"])


def check_worker_scaling() -> None:
    scaled = kubectl("get", "scaledobject", "simulation-worker")["spec"]
    low, high = scaled["minReplicaCount"], scaled["maxReplicaCount"]

    api = login(Api(GATEWAY_URL), os.environ.get("ADMIN_EMAIL", "admin@simiem.local"), os.environ.get("ADMIN_PASSWORD", "admin123")).api
    city = generate_city(api, "scaling")

    deadline = time.monotonic() + 300
    while workers() != (low, low) or worker_pods() != low:
        if time.monotonic() > deadline:
            fail(f"the workers did not settle at the minimum of {low} before the test")
        time.sleep(3)

    print(f"--- {JOBS} simulations of {DAYS} days each, workers may scale between {low} and {high}")
    start_date, end_date = "2026-01-01", f"2026-01-{DAYS:02d}"
    job_ids = []
    for _ in range(JOBS):
        resp = api.post("/api/simulation/jobs/simulate", json={"city_id": city["id"], "start_date": start_date, "end_date": end_date})
        assert resp.status_code == 202, resp.text
        job_ids.append(resp.json()["job_id"])

    print(f"{'seconds':>8} {'waiting':>8} {'running':>8} {'finished':>9} {'workers':>8} {'ready':>6}")
    started = time.monotonic()
    peak = 0
    first_scale_up = None
    all_done_at = None
    last_line = None
    previous_total = low
    removed_too_early = None
    deadline = started + 1200
    while True:
        jobs = {j["job_id"]: j["status"] for j in api.get(f"/api/simulation/jobs?city_id={city['id']}&type=simulate").json()}
        statuses = [jobs[j] for j in job_ids]
        if "failed" in statuses:
            fail("a simulation failed during the scaling test")
        waiting, running, finished = statuses.count("queued"), statuses.count("started"), statuses.count("finished")
        total, ready = workers()
        elapsed = time.monotonic() - started
        peak = max(peak, ready)
        if first_scale_up is None and ready > low:
            first_scale_up = elapsed
        if all_done_at is None and finished == JOBS:
            all_done_at = elapsed

        # A worker may only go when there are more workers than unfinished jobs.
        if total < previous_total and total < min(waiting + running, high) and removed_too_early is None:
            removed_too_early = (elapsed, previous_total, total, waiting, running)
        previous_total = total

        line = (waiting, running, finished, total, ready)
        if line != last_line:
            print(f"{elapsed:8.0f} {waiting:8d} {running:8d} {finished:9d} {total:8d} {ready:6d}")
            last_line = line

        if all_done_at is not None and (total, ready) == (low, low):
            break
        if time.monotonic() > deadline:
            fail(f"not back at {low} worker(s) with every job finished after 20 minutes")
        time.sleep(2)

    if peak <= low:
        fail(f"the workers never grew beyond {low}")
    print(f"ok    workers grew from {low} to {peak} (first extra worker ready after {first_scale_up:.0f}s)")
    print(f"ok    all {JOBS} simulations finished after {all_done_at:.0f}s")
    print(f"ok    back at {low} worker(s) after {time.monotonic() - started:.0f}s")
    if removed_too_early is not None:
        at, before, after, waiting, running = removed_too_early
        fail(f"workers were reduced from {before} to {after} after {at:.0f}s while {waiting} job(s) were waiting and {running} running")
    print("ok    no worker was removed while there was work for it")

    # A removed worker has nothing left to compute, so it must stop at once.
    deadline = time.monotonic() + 120
    while worker_pods() != low:
        if time.monotonic() > deadline:
            fail("a removed worker is still there two minutes after the last job: it did not react to being stopped")
        time.sleep(3)
    print(f"ok    every removed worker has stopped ({time.monotonic() - started:.0f}s)")


if __name__ == "__main__":
    check_service_autoscalers()
    check_worker_scaling()
