"""Records what the cluster looks like while an experiment runs.

Every few seconds: the copies of each workload (wanted and ready), the CPU
figure each service autoscaler sees, the number of unfinished jobs the worker
autoscaler sees, the CPU each component really uses, and the number of nodes.
One line per value, so any of them can be plotted against time afterwards.

    python sampler.py <out.csv>      # until interrupted (Ctrl-C, SIGTERM)

Uses the cluster of the current kubectl context, through one "kubectl proxy"
that stays open for the whole recording. Starting kubectl for every reading
costs a new connection each time and, worse, kubectl first asks every
extension API of the cluster what it offers. Two of those (the metrics) are
served by pods in the cluster, so on a cluster under heavy load kubectl hangs
exactly when the recording matters. The proxy is asked for plain paths and
skips all that.
"""

from __future__ import annotations

import csv
import json
import re
import signal
import subprocess
import sys
import time
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

NAMESPACE = "simiem"
INTERVAL_SECONDS = 3
# a reading that takes longer than this is dropped, the next one is due anyway
READ_TIMEOUT_SECONDS = 6

running = True


def stop(*_):
    global running
    running = False


class Cluster:
    """The cluster's API, through a local kubectl proxy."""

    def __init__(self) -> None:
        self.proxy: subprocess.Popen | None = None
        self.url = ""

    def connect(self) -> None:
        self.close()
        # port 0: any free port; the proxy prints the one it took
        self.proxy = subprocess.Popen(["kubectl", "proxy", "--port=0"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        line = self.proxy.stdout.readline()
        port = re.search(r":(\d+)\s*$", line)
        if not port:
            raise RuntimeError(f"kubectl proxy did not start: {line.strip()!r}")
        self.url = f"http://127.0.0.1:{port.group(1)}"

    def close(self) -> None:
        if self.proxy and self.proxy.poll() is None:
            self.proxy.terminate()
            self.proxy.wait()
        self.proxy = None

    def get(self, path: str) -> dict:
        if self.proxy is None or self.proxy.poll() is not None:
            self.connect()
        with urllib.request.urlopen(self.url + path, timeout=READ_TIMEOUT_SECONDS) as response:
            return json.load(response)


def cpu_millicores(quantity: str) -> float:
    """A CPU quantity of the metrics API ("1234567n", "250u", "12m", "1") in thousandths of a core."""
    for suffix, per_core in (("n", 1e9), ("u", 1e6), ("m", 1e3)):
        if quantity.endswith(suffix):
            return float(quantity[:-1]) / per_core * 1000
    return float(quantity) * 1000


def workloads(cluster: Cluster) -> list[tuple[str, float]]:
    values: list[tuple[str, float]] = []
    for deployment in cluster.get(f"/apis/apps/v1/namespaces/{NAMESPACE}/deployments")["items"]:
        name = deployment["metadata"]["name"]
        status = deployment.get("status", {})
        values.append((f"replicas/{name}", status.get("replicas", 0)))
        values.append((f"ready/{name}", status.get("readyReplicas", 0)))
    return values


def autoscalers(cluster: Cluster) -> list[tuple[str, float]]:
    values: list[tuple[str, float]] = []
    unfinished = 0.0
    for hpa in cluster.get(f"/apis/autoscaling/v2/namespaces/{NAMESPACE}/horizontalpodautoscalers")["items"]:
        target = hpa["spec"]["scaleTargetRef"]["name"]
        for metric in hpa.get("status", {}).get("currentMetrics") or []:
            if metric.get("type") == "Resource":
                cpu = metric["resource"]["current"].get("averageUtilization")
                if cpu is not None:
                    values.append((f"cpu_percent/{target}", cpu))
            elif metric.get("type") == "External":
                # KEDA reports the number of unfinished jobs divided by the current number of workers
                average = metric["external"]["current"].get("averageValue", "0")
                per_worker = float(average[:-1]) / 1000 if average.endswith("m") else float(average)
                unfinished += per_worker * max(hpa.get("status", {}).get("currentReplicas", 1), 1)
    values.append(("jobs_unfinished", round(unfinished)))
    return values


def nodes(cluster: Cluster) -> list[tuple[str, float]]:
    items = cluster.get("/api/v1/nodes")["items"]
    ready = sum(
        1
        for node in items
        if any(c["type"] == "Ready" and c["status"] == "True" for c in node["status"]["conditions"])
    )
    return [("nodes", len(items)), ("nodes_ready", ready)]


def cpu_in_use(cluster: Cluster) -> list[tuple[str, float]]:
    """The CPU each component uses, all its pods together, in thousandths of a
    core. From the metrics server, which refreshes its figures about every 15
    seconds."""
    used: dict[str, float] = defaultdict(float)
    for pod in cluster.get(f"/apis/metrics.k8s.io/v1beta1/namespaces/{NAMESPACE}/pods")["items"]:
        app = pod["metadata"].get("labels", {}).get("app")
        if app:
            used[app] += sum(cpu_millicores(container["usage"]["cpu"]) for container in pod["containers"])
    return [(f"cpu_millicores/{app}", round(value)) for app, value in sorted(used.items())]


READINGS = (workloads, autoscalers, nodes, cpu_in_use)


def sample(cluster: Cluster, pool: ThreadPoolExecutor) -> list[tuple[str, float]]:
    """All readings at once. One that fails is left out of this sample and
    does not cost the others."""
    values: list[tuple[str, float]] = []
    for reading, future in [(reading, pool.submit(reading, cluster)) for reading in READINGS]:
        try:
            values.extend(future.result())
        except Exception as error:  # a hiccup of the API server must not end the recording
            print(f"sampler: {reading.__name__}: {error}", file=sys.stderr)
    return values


def main() -> None:
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    cluster = Cluster()
    cluster.connect()
    started = time.monotonic()
    try:
        with open(sys.argv[1], "w", newline="") as handle, ThreadPoolExecutor(len(READINGS)) as pool:
            writer = csv.writer(handle)
            writer.writerow(["time", "seconds", "series", "value"])
            while running:
                tick = time.monotonic()
                now = datetime.now(tz=timezone.utc).isoformat(timespec="seconds")
                for series, value in sample(cluster, pool):
                    writer.writerow([now, round(tick - started, 1), series, value])
                handle.flush()
                time.sleep(max(0.0, INTERVAL_SECONDS - (time.monotonic() - tick)))
    finally:
        cluster.close()


if __name__ == "__main__":
    main()
