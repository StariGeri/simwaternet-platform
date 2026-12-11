"""Checks the monitoring of the cluster of the current kubectl context.

Monitoring that silently shows nothing is worse than none, so this asks
Prometheus and Grafana themselves:

- Prometheus scrapes what the chart does not collect by itself: the proxies of
  the public entry and KEDA
- every query of the dashboard is one Prometheus accepts, and the ones that
  must always have data have data
- the alerts of this system are loaded and can be evaluated
- Grafana serves the dashboard

Prometheus is reached through the cluster's API. Grafana needs its password,
which is read from the cluster's secret and used over a port-forward.
"""

from __future__ import annotations

import base64
import json
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

NAMESPACE = "monitoring"
PROMETHEUS = f"/api/v1/namespaces/{NAMESPACE}/services/monitoring-prometheus:9090/proxy/api/v1"
HERE = Path(__file__).resolve().parent
DASHBOARD = HERE.parents[1] / "terraform" / "modules" / "platform" / "monitoring" / "dashboard.json"

# Scraped by the definitions in infra/terraform/modules/platform/monitoring/monitors.yaml.
TARGETS = {"monitoring/public-entry": "the proxies of the public entry", "keda-operator": "KEDA"}
# Panels that have data whenever the system runs. The others may be empty by
# nature (restarts, failures, pending pods: nothing to show when all is well).
ALWAYS_HAVE_DATA = {
    "Requests per second", "CPU the autoscalers see", "Copies ready", "CPU in use",
    "Unfinished jobs and workers", "Nodes", "CPU reserved against CPU available",
    "PostgreSQL: CPU used and reserved", "Container restarts",
}
ALERTS = {"SimiemContainerRestarting", "SimiemAutoscalerAtItsMaximum", "SimiemRequestsFailing",
          "SimiemDatabaseAtItsReservation", "SimiemJobsNotProgressing"}

failed = False


def report(ok: bool, text: str) -> None:
    global failed
    print(f"{'ok  ' if ok else 'FAIL'}  {text}", flush=True)
    failed = failed or not ok


def raw(path: str) -> dict:
    """A GET through the cluster's API, tried again when the connection drops."""
    error = ""
    for _ in range(4):
        result = subprocess.run(["kubectl", "get", "--raw", path, "--request-timeout=40s"], capture_output=True, text=True)
        if result.returncode == 0:
            return json.loads(result.stdout)
        error = result.stderr.strip()
        time.sleep(3)
    raise RuntimeError(error)


def query(expression: str) -> dict:
    return raw(f"{PROMETHEUS}/query?query={urllib.parse.quote(expression)}")


def has_data(expression: str, wait_seconds: int = 0) -> bool:
    deadline = time.monotonic() + wait_seconds
    while True:
        if query(expression)["data"]["result"]:
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(10)


def grafana_dashboard_title() -> str:
    """The title of this system's dashboard as Grafana has it, or "" when it does not."""
    secret = json.loads(subprocess.run(
        ["kubectl", "-n", NAMESPACE, "get", "secret", "grafana-admin", "-o", "json", "--request-timeout=40s"],
        capture_output=True, text=True, check=True).stdout)["data"]
    user, password = (base64.b64decode(secret[key]).decode() for key in ("admin-user", "admin-password"))
    # port 0: any free port; kubectl prints the one it took
    forward = subprocess.Popen(["kubectl", "-n", NAMESPACE, "port-forward", "svc/monitoring-grafana", ":80"],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    try:
        port = re.search(r":(\d+) ->", forward.stdout.readline())
        if not port:
            return ""
        request = urllib.request.Request(f"http://127.0.0.1:{port.group(1)}/api/dashboards/uid/simiem")
        request.add_header("Authorization", "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode())
        for _ in range(6):
            try:
                with urllib.request.urlopen(request, timeout=20) as response:
                    return json.load(response).get("dashboard", {}).get("title", "")
            except OSError:
                time.sleep(5)
        return ""
    finally:
        forward.terminate()
        forward.wait()


def main() -> None:
    # a new target is scraped within a minute or two of its definition
    for job, what in TARGETS.items():
        report(has_data(f'up{{job="{job}"}} == 1', wait_seconds=180), f"Prometheus scrapes {what}")

    panels = [p for p in json.loads(DASHBOARD.read_text())["panels"] if p["type"] != "row"]
    rejected, empty = [], []
    for panel in panels:
        for target in panel["targets"]:
            try:
                answer = query(target["expr"])
            except RuntimeError as error:
                rejected.append(f"{panel['title']}: {error}")
                continue
            if answer.get("status") != "success":
                rejected.append(f"{panel['title']}: {answer.get('error')}")
        if panel["title"] in ALWAYS_HAVE_DATA and not any(has_data(t["expr"], wait_seconds=120) for t in panel["targets"]):
            empty.append(panel["title"])
    report(not rejected, f"Prometheus accepts every query of the dashboard ({len(panels)} charts)" + "".join(f"\n        {r}" for r in rejected))
    report(not empty, "the charts that always have something to show have data" + (f": empty: {', '.join(empty)}" if empty else ""))

    rules = {}
    for _ in range(12):
        groups = raw(f"{PROMETHEUS}/rules?type=alert")["data"]["groups"]
        rules = {rule["name"]: rule["health"] for group in groups if group["name"] == "simiem" for rule in group["rules"]}
        if ALERTS <= set(rules) and all(rules[name] == "ok" for name in ALERTS):
            break
        time.sleep(10)
    missing = sorted(ALERTS - set(rules))
    unhealthy = sorted(name for name in ALERTS & set(rules) if rules[name] != "ok")
    report(not missing and not unhealthy, f"the {len(ALERTS)} alerts of the system are loaded and can be evaluated"
           + (f": missing {missing}" if missing else "") + (f": cannot be evaluated {unhealthy}" if unhealthy else ""))

    report(grafana_dashboard_title() == "SIM-IEM", "Grafana serves the dashboard")

    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
