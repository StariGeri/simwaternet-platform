"""How simulation throughput depends on the number of workers.

The same batch of simulations is submitted several times:

- once for each fixed number of workers (autoscaling paused at that number),
  which gives the scaling curve: how much faster N workers finish the batch
  than one;
- optionally once with autoscaling on, starting from the minimum, which shows
  what the autoscaler achieves on its own and at what cost in worker time.

For every job the system's own records give when it was submitted, when a
worker started it and when it finished, so waiting time and run time are
measured by the system, not by this script.

    python jobs.py <results dir> --workers 1,2,4,8 --jobs 16 --days 30 --autoscaled

Reaches the API through GATEWAY_URL (a port-forward is enough: this is a
handful of requests) and steers the workers with kubectl.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import statistics
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests" / "integration"))
from client import Api, generate_city, login  # noqa: E402

NAMESPACE = "simiem"
GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://localhost:18080")
PAUSE_ANNOTATION = "autoscaling.keda.sh/paused-replicas"


def kubectl(*args: str) -> str:
    return subprocess.run(["kubectl", "-n", NAMESPACE, *args], check=True, capture_output=True, text=True).stdout.strip()


def workers() -> tuple[int, int]:
    status = json.loads(kubectl("get", "deployment", "simulation-worker", "-o", "json")).get("status", {})
    return status.get("replicas", 0), status.get("readyReplicas", 0)


def hold_workers_at(count: int | None) -> None:
    """Pause autoscaling at a number of workers, or hand control back to it."""
    if count is None:
        kubectl("annotate", "scaledobject", "simulation-worker", f"{PAUSE_ANNOTATION}-")
    else:
        kubectl("annotate", "scaledobject", "simulation-worker", f"{PAUSE_ANNOTATION}={count}", "--overwrite")


def wait_for_workers(count: int, timeout: float = 900) -> None:
    deadline = time.monotonic() + timeout
    while workers() != (count, count):
        if time.monotonic() > deadline:
            raise SystemExit(f"the workers did not settle at {count}: {workers()}")
        time.sleep(2)


def parse(timestamp: str) -> datetime:
    return datetime.fromisoformat(timestamp.replace("Z", "+00:00"))


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(share * (len(ordered) - 1)))]


def run_batch(api: Api, city_id: int, label: str, jobs: int, days: int, results: Path) -> dict:
    """Submit the batch, follow it to the end, and return its summary."""
    body = {"city_id": city_id, "start_date": "2026-01-01", "end_date": f"2026-01-{days:02d}"}
    job_ids, submit_ms = [], []
    started = time.monotonic()
    for _ in range(jobs):
        before = time.monotonic()
        response = api.post("/api/simulation/jobs/simulate", json=body)
        submit_ms.append((time.monotonic() - before) * 1000)
        assert response.status_code == 202, response.text
        job_ids.append(response.json()["job_id"])

    timeline, worker_seconds, last_tick, last_line = [], 0.0, started, None
    while True:
        listed = {j["job_id"]: j for j in api.get(f"/api/simulation/jobs?city_id={city_id}&type=simulate").json()}
        statuses = [listed[j]["status"] for j in job_ids]
        if "failed" in statuses:
            raise SystemExit(f"{label}: a simulation failed")
        total, ready = workers()
        now = time.monotonic()
        worker_seconds += ready * (now - last_tick)
        last_tick = now
        row = (statuses.count("queued"), statuses.count("started"), statuses.count("finished"), total, ready)
        timeline.append((label, round(now - started, 1), *row))
        if row != last_line:
            print(f"  {now - started:6.0f}s  waiting {row[0]:3d}  running {row[1]:3d}  finished {row[2]:3d}  workers {row[4]}")
            last_line = row
        if row[2] == jobs:
            break
        time.sleep(2)

    records = [listed[j] for j in job_ids]
    created = [parse(r["created_at"]) for r in records]
    began = [parse(r["started_at"]) for r in records]
    ended = [parse(r["completed_at"]) for r in records]
    waits = [(b - c).total_seconds() for b, c in zip(began, created)]
    runs = [(e - b).total_seconds() for e, b in zip(ended, began)]
    makespan = (max(ended) - min(created)).total_seconds()

    with open(results / "jobs.csv", "a", newline="") as handle:
        writer = csv.writer(handle)
        for record, wait, run, ms in zip(records, waits, runs, submit_ms):
            writer.writerow([label, record["job_id"], record["created_at"], record["started_at"], record["completed_at"],
                             round(wait, 2), round(run, 2), round(ms, 1)])
    with open(results / "timeline.csv", "a", newline="") as handle:
        csv.writer(handle).writerows(timeline)

    return {
        "run": label,
        "jobs": jobs,
        "makespan_s": round(makespan, 1),
        "jobs_per_minute": round(jobs / makespan * 60, 2),
        "wait_median_s": round(statistics.median(waits), 1),
        "wait_p95_s": round(percentile(waits, 0.95), 1),
        "run_mean_s": round(statistics.mean(runs), 1),
        "submit_p95_ms": round(percentile(submit_ms, 0.95), 1),
        "peak_workers": max(row[6] for row in timeline),
        "worker_seconds": round(worker_seconds),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("results", type=Path)
    parser.add_argument("--workers", default="1,2,4,8", help="fixed worker counts to measure, comma separated")
    parser.add_argument("--jobs", type=int, default=16, help="simulations per batch")
    parser.add_argument("--days", type=int, default=30, help="simulated days per job (1-30)")
    parser.add_argument("--autoscaled", action="store_true", help="also run the batch with autoscaling on")
    args = parser.parse_args()
    counts = [int(c) for c in args.workers.split(",") if c]

    args.results.mkdir(parents=True, exist_ok=True)
    with open(args.results / "jobs.csv", "w", newline="") as handle:
        csv.writer(handle).writerow(["run", "job_id", "created_at", "started_at", "completed_at", "wait_s", "run_s", "submit_ms"])
    with open(args.results / "timeline.csv", "w", newline="") as handle:
        csv.writer(handle).writerow(["run", "seconds", "waiting", "running", "finished", "workers", "ready"])

    api = login(Api(GATEWAY_URL), os.environ.get("ADMIN_EMAIL", "admin@simiem.local"), os.environ.get("ADMIN_PASSWORD", "admin123")).api
    city = generate_city(api, "throughput")
    scaled = json.loads(kubectl("get", "scaledobject", "simulation-worker", "-o", "json"))["spec"]
    low, high = scaled["minReplicaCount"], scaled["maxReplicaCount"]

    summaries = []
    try:
        for count in counts:
            print(f"--- {count} worker(s), fixed: {args.jobs} simulations of {args.days} days")
            hold_workers_at(count)
            wait_for_workers(count)
            summaries.append({**run_batch(api, city["id"], f"{count}", args.jobs, args.days, args.results), "workers": count})

        if args.autoscaled:
            hold_workers_at(None)
            wait_for_workers(low)
            print(f"--- autoscaled, {low} to {high} workers: {args.jobs} simulations of {args.days} days")
            summaries.append({**run_batch(api, city["id"], "auto", args.jobs, args.days, args.results), "workers": None})
    finally:
        hold_workers_at(None)

    baseline = next((s for s in summaries if s["workers"] == 1), None)
    for summary in summaries:
        if baseline and summary["workers"]:
            summary["speedup"] = round(baseline["makespan_s"] / summary["makespan_s"], 2)
            summary["efficiency"] = round(summary["speedup"] / summary["workers"], 2)
        else:
            summary["speedup"] = summary["efficiency"] = ""

    columns = ["run", "workers", "jobs", "makespan_s", "jobs_per_minute", "speedup", "efficiency",
               "wait_median_s", "wait_p95_s", "run_mean_s", "submit_p95_ms", "peak_workers", "worker_seconds"]
    with open(args.results / "summary.csv", "w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        writer.writerows(summaries)

    print()
    print(f"{'run':>5} {'finish all':>11} {'jobs/min':>9} {'speedup':>8} {'efficiency':>11} {'wait p95':>9} {'submit p95':>11} {'worker time':>12}")
    for s in summaries:
        speedup = f"{s['speedup']}x" if s["speedup"] != "" else "-"
        efficiency = f"{s['efficiency'] * 100:.0f}%" if s["efficiency"] != "" else "-"
        print(f"{s['run']:>5} {s['makespan_s']:>10.0f}s {s['jobs_per_minute']:>9.1f} {speedup:>8} {efficiency:>11} "
              f"{s['wait_p95_s']:>8.0f}s {s['submit_p95_ms']:>9.0f}ms {s['worker_seconds']:>11d}s")


if __name__ == "__main__":
    main()
