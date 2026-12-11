"""Demo accounts with cities and simulations, for trying the system by hand.

    make demo-local     # the local cluster
    make demo-cloud     # DigitalOcean

Through the API, like any other client, it creates:

- an operator and a viewer, with the logins Terraform keeps in the
  demo-accounts secret (the administrator exists already)
- cities of every style, owned by the operator and by the administrator,
  some shared and some not, so that each role meets every rule of
  services/simulation/access.py
- simulations of each city over a few days of December 2026

Run again, it adds only what is missing. It never changes or deletes
anything that is there. The cluster is reached through a port-forward to
the gateway, like the checks (verify.sh) do.
"""

from __future__ import annotations

import base64
import json
import os
import shlex
import socket
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests" / "integration"))
from client import Account, Api, login, wait_for_job  # noqa: E402

NAMESPACE = "simiem"
# Each job here takes seconds; the limit is for a cluster that is busy or adding a node.
JOB_TIMEOUT_SECONDS = 900


@dataclass(frozen=True)
class Simulation:
    start_date: str
    end_date: str
    random_anomalies: int = 0
    age: int = 10
    day_type: str | None = None

    def request(self) -> dict:
        return {
            "start_date": self.start_date,
            "end_date": self.end_date,
            "day_type": self.day_type,
            "age": self.age,
            "random_anomalies": self.random_anomalies,
        }


@dataclass(frozen=True)
class City:
    owner: str
    name: str
    template: str
    size: int
    seed: int
    shared_with: tuple[str, ...] = ()
    simulations: tuple[Simulation, ...] = field(default_factory=tuple)


# What each role sees:
#
# | city             | operator          | viewer        | admin |
# |------------------|-------------------|---------------|-------|
# | Oakridge         | owns: runs        | shared: views | all   |
# | Old Harbour      | owns: runs        | shared: views | all   |
# | Pine Valley      | owns: runs        | -             | all   |
# | Central District | shared: views     | shared: views | owns  |
# | Northfield       | -                 | -             | owns  |
CITIES = (
    City("operator", "Oakridge", "default", 1000, 963, ("viewer",), (
        # a whole week: weekdays and a weekend, each with its own consumption profile
        Simulation("2026-12-07", "2026-12-13"),
        # one day of an old network, with anomalies placed at random
        Simulation("2026-12-14", "2026-12-14", random_anomalies=20, age=60),
    )),
    City("operator", "Old Harbour", "historic", 1500, 2024, ("viewer",), (
        Simulation("2026-12-01", "2026-12-03"),
    )),
    City("operator", "Pine Valley", "mountain", 1000, 1200, (), (
        Simulation("2026-12-05", "2026-12-06"),
    )),
    City("admin", "Central District", "metropolis", 1000, 1848, ("operator", "viewer"), (
        Simulation("2026-12-10", "2026-12-10"),
    )),
    City("admin", "Northfield", "default", 1000, 2718, (), (
        Simulation("2026-12-02", "2026-12-02", day_type="weekend"),
    )),
)


def fail(message: str) -> None:
    print(f"FAIL  {message}")
    sys.exit(1)


def expect(response: requests.Response, status: int, what: str):
    if response.status_code != status:
        fail(f"{what}: {response.status_code} {response.text}")
    return response.json()


def secret(kubectl: list[str], name: str) -> dict[str, str]:
    out = subprocess.run(
        [*kubectl, "-n", NAMESPACE, "get", "secret", name, "-o", "jsonpath={.data}"],
        check=True, capture_output=True, text=True,
    ).stdout
    return {key: base64.b64decode(value).decode() for key, value in json.loads(out).items()}


def forward_gateway(kubectl: list[str]) -> tuple[subprocess.Popen, str]:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    forward = subprocess.Popen(
        [*kubectl, "-n", NAMESPACE, "port-forward", "svc/gateway", f"{port}:8080"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    url = f"http://localhost:{port}"
    for _ in range(30):
        try:
            requests.get(url + "/health", timeout=2)
            return forward, url
        except requests.ConnectionError:
            time.sleep(1)
    forward.terminate()
    fail("the port-forward to the gateway did not come up")


def ensure_account(anon: Api, admin: Account, role: str, email: str, password: str) -> Account:
    """Log in as the account, after registering it and giving it its role if needed."""
    created = anon.post("/api/auth/login", json={"email": email, "password": password}).status_code == 401
    if created:
        resp = anon.post("/api/auth/register", json={"email": email, "password": password})
        if resp.status_code == 409:
            fail(f"{email} exists, with another password than the one in the demo-accounts secret")
        expect(resp, 201, f"registering {email}")
    account = login(anon, email, password)
    if account.role != role:
        # registration always gives a viewer; only an administrator promotes
        expect(admin.api.patch(f"/api/users/{account.id}/role", json={"role": role}), 200, f"making {email} {role}")
        account = login(anon, email, password)
    print(f"ok    {email}: {role}{' (created)' if created else ''}")
    return account


def ensure_city(owner: Account, spec: City) -> dict:
    for city in expect(owner.api.get("/api/cities/list"), 200, "listing cities"):
        if city["name"] == spec.name and city.get("owner_id") == owner.id:
            print(f"ok    {spec.name}: there already")
            return city
    started = time.monotonic()
    job = expect(owner.api.post("/api/cities/generate", json={
        "name": spec.name, "template": spec.template, "seed": spec.seed, "width": spec.size, "height": spec.size,
    }), 202, f"generating {spec.name}")
    job = wait_for_job(owner.api, job["job_id"], JOB_TIMEOUT_SECONDS)
    if job["status"] != "finished":
        fail(f"generating {spec.name} ended as {job['status']}")
    city = expect(owner.api.get(f"/api/cities/{job['city_id']}"), 200, f"reading {spec.name}")
    print(f"ok    {spec.name}: generated in {time.monotonic() - started:.0f}s, "
          f"{len(city['roads'])} roads, {len(city['buildings'])} buildings")
    return city


def ensure_simulation(owner: Account, city: dict, spec: Simulation) -> None:
    what = f"{city['name']}, {spec.start_date} to {spec.end_date}"
    jobs = expect(owner.api.get("/api/simulation/jobs", params={"city_id": city["id"], "type": "simulate"}), 200, "listing jobs")
    same = [job for job in jobs if job["params"] == spec.request() and job["status"] != "failed"]
    if any(job["status"] == "finished" for job in same):
        print(f"ok    {what}: simulated already")
        return
    started = time.monotonic()
    # one left unfinished by an earlier run is waited for, not repeated
    job_id = same[0]["job_id"] if same else expect(
        owner.api.post("/api/simulation/jobs/simulate", json={"city_id": city["id"], **spec.request()}),
        202, f"simulating {what}",
    )["job_id"]
    job = wait_for_job(owner.api, job_id, JOB_TIMEOUT_SECONDS)
    if job["status"] != "finished":
        fail(f"simulating {what} ended as {job['status']}")
    print(f"ok    {what}: simulated in {time.monotonic() - started:.0f}s")


def main() -> None:
    kubectl = shlex.split(os.environ.get("KUBECTL", "kubectl"))
    admin_login = secret(kubectl, "admin-credentials")
    demo_logins = secret(kubectl, "demo-accounts")
    forward, gateway_url = forward_gateway(kubectl)
    try:
        anon = Api(gateway_url)
        accounts = {"admin": login(anon, admin_login["ADMIN_EMAIL"], admin_login["ADMIN_PASSWORD"])}
        for role in ("operator", "viewer"):
            prefix = role.upper()
            accounts[role] = ensure_account(anon, accounts["admin"], role, demo_logins[f"{prefix}_EMAIL"], demo_logins[f"{prefix}_PASSWORD"])

        # Simulations one after another: a batch would scale the workers up,
        # and with them the nodes of a cluster sized for hardly any traffic.
        for spec in CITIES:
            owner = accounts[spec.owner]
            city = ensure_city(owner, spec)
            for role in spec.shared_with:
                expect(owner.api.post(f"/api/cities/{city['id']}/shares", json={"email": accounts[role].email}),
                       201, f"sharing {spec.name} with {role}")
            if spec.shared_with:
                print(f"ok    {spec.name}: shared with {', '.join(accounts[role].email for role in spec.shared_with)}")
            for simulation in spec.simulations:
                ensure_simulation(owner, city, simulation)
    finally:
        forward.terminate()

    print("\nlogins (passwords: the demo-accounts secret, or `terraform output -json demo_accounts`)")
    for role, account in accounts.items():
        print(f"  {role:<9} {account.email}")


if __name__ == "__main__":
    main()
