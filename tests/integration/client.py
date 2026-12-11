"""Small HTTP helpers shared by the integration tests.

Every request goes through the gateway, exactly like a browser or any other
client would. The tests never talk to a service or a database directly. The
one exception is run_in_worker, for states that only a failure leaves behind.
"""

from __future__ import annotations

import base64
import json
import subprocess
import time
import uuid
from dataclasses import dataclass

import requests

JOB_TIMEOUT_SECONDS = 300
REQUEST_TIMEOUT_SECONDS = 30
FINAL_STATUSES = ("finished", "failed")
# A mid-sized procedural city: 113 roads, 13 buildings.
DEFAULT_SEED = 963
# A seed for which the generator places roads but not a single building.
NO_BUILDINGS_SEED = 142


class Api:
    """A client of the gateway, optionally acting as a logged-in user."""

    def __init__(self, gateway_url: str, token: str | None = None, credentials: tuple[str, str] | None = None):
        self.gateway_url = gateway_url.rstrip("/")
        self.token = token
        # Access tokens live for 15 minutes. A client that knows its
        # credentials logs in again when its token has expired, so a slow run
        # (a loaded cluster) does not fail for that reason alone.
        self.credentials = credentials

    def request(self, method: str, path: str, **kwargs) -> requests.Response:
        headers = dict(kwargs.pop("headers", None) or {})
        own_token = bool(self.token) and "Authorization" not in headers
        if own_token:
            headers["Authorization"] = f"Bearer {self.token}"
        kwargs.setdefault("timeout", REQUEST_TIMEOUT_SECONDS)
        response = requests.request(method, self.gateway_url + path, headers=headers, **kwargs)

        if response.status_code == 401 and own_token and self.credentials and self._log_in_again():
            headers["Authorization"] = f"Bearer {self.token}"
            response = requests.request(method, self.gateway_url + path, headers=headers, **kwargs)
        return response

    def _log_in_again(self) -> bool:
        email, password = self.credentials
        response = requests.post(
            self.gateway_url + "/api/auth/login",
            json={"email": email, "password": password},
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        if response.status_code != 200:
            return False
        self.token = response.json()["access_token"]
        return True

    def get(self, path: str, **kwargs) -> requests.Response:
        return self.request("GET", path, **kwargs)

    def post(self, path: str, **kwargs) -> requests.Response:
        return self.request("POST", path, **kwargs)

    def patch(self, path: str, **kwargs) -> requests.Response:
        return self.request("PATCH", path, **kwargs)

    def delete(self, path: str, **kwargs) -> requests.Response:
        return self.request("DELETE", path, **kwargs)

    def with_token(self, token: str | None, credentials: tuple[str, str] | None = None) -> "Api":
        return Api(self.gateway_url, token, credentials)


@dataclass
class Account:
    """A user that exists in the system, with a client logged in as them."""

    id: int
    email: str
    password: str
    role: str
    api: Api
    refresh_token: str


def unique(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def login(anon: Api, email: str, password: str) -> Account:
    resp = anon.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, f"login as {email} failed: {resp.status_code} {resp.text}"
    body = resp.json()
    return Account(
        id=body["user"]["id"],
        email=email,
        password=password,
        role=body["user"]["role"],
        api=anon.with_token(body["access_token"], (email, password)),
        refresh_token=body["refresh_token"],
    )


def register(anon: Api, role_hint: str = "viewer") -> Account:
    """Register a brand new account. Registration always yields a viewer."""
    email = f"{unique(role_hint)}@integration.test"
    password = "correct-horse-battery"
    resp = anon.post("/api/auth/register", json={"email": email, "password": password})
    assert resp.status_code == 201, f"register failed: {resp.status_code} {resp.text}"
    body = resp.json()
    return Account(
        id=body["user"]["id"],
        email=email,
        password=password,
        role=body["user"]["role"],
        api=anon.with_token(body["access_token"], (email, password)),
        refresh_token=body["refresh_token"],
    )


def create_account(anon: Api, admin: Account, role: str) -> Account:
    """Register an account and, for non-viewers, have the admin promote it.

    The role lives in the access token, so the account logs in again after the
    promotion to pick it up.
    """
    account = register(anon, role)
    if role == "viewer":
        return account
    resp = admin.api.patch(f"/api/users/{account.id}/role", json={"role": role})
    assert resp.status_code == 200, f"promotion failed: {resp.status_code} {resp.text}"
    return login(anon, account.email, account.password)


def wait_for_job(api: Api, job_id: str, timeout: float = JOB_TIMEOUT_SECONDS) -> dict:
    """Poll a job until it reaches a final status and return its last state."""
    deadline = time.monotonic() + timeout
    while True:
        resp = api.get(f"/api/simulation/jobs/{job_id}")
        assert resp.status_code == 200, f"job {job_id}: {resp.status_code} {resp.text}"
        job = resp.json()
        if job["status"] in FINAL_STATUSES:
            return job
        assert time.monotonic() < deadline, f"job {job_id} still '{job['status']}' after {timeout}s"
        time.sleep(1)


def generate_city(api: Api, name_prefix: str = "city", seed: int | None = DEFAULT_SEED) -> dict:
    """Generate a city and return its detail once the job has finished.

    The seed fixes the layout, so every run tests the same city. Pass
    seed=None for a random one.
    """
    body = {"name": unique(name_prefix)}
    if seed is not None:
        body["seed"] = seed
    resp = api.post("/api/cities/generate", json=body)
    assert resp.status_code == 202, f"generate failed: {resp.status_code} {resp.text}"
    job = wait_for_job(api, resp.json()["job_id"])
    assert job["status"] == "finished", f"generation job ended as {job['status']}"
    detail = api.get(f"/api/cities/{job['city_id']}")
    assert detail.status_code == 200, f"city detail failed: {detail.status_code} {detail.text}"
    return detail.json()


def submit_simulation(api: Api, city_id: int, **params) -> dict:
    resp = api.post("/api/simulation/jobs/simulate", json={"city_id": city_id, **params})
    assert resp.status_code == 202, f"simulate failed: {resp.status_code} {resp.text}"
    return resp.json()


def run_simulation(api: Api, city_id: int, **params) -> dict:
    """Submit a simulation and wait until it has finished."""
    job = wait_for_job(api, submit_simulation(api, city_id, **params)["job_id"])
    assert job["status"] == "finished", f"simulation job ended as {job['status']}"
    return job


def forge_token(token: str, **claims) -> str:
    """Rewrite claims of a JWT while keeping its original signature.

    This is what an attacker without the signing key can do. The gateway must
    reject the result.
    """
    header, payload, signature = token.split(".")
    decoded = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    decoded.update(claims)
    forged = base64.urlsafe_b64encode(json.dumps(decoded).encode()).rstrip(b"=").decode()
    return f"{header}.{forged}.{signature}"


def unsigned_token(token: str) -> str:
    """The same claims as an unsigned 'alg: none' token."""
    _, payload, _ = token.split(".")
    header = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
    return f"{header}.{payload}."


def run_in_worker(worker: list[str], script: str, *args) -> dict:
    """Run a Python script inside a simulation worker; what it printed last, as JSON.

    The worker has the task code and both databases at hand, so a test can
    recreate what a lost worker leaves behind and let the real code run on
    it. The simulator prints as well, so a script reports on its last line.
    `worker` is the command of the "worker" fixture.
    """
    done = subprocess.run(
        [*worker, "python", "-", *map(str, args)],
        input=script,
        capture_output=True,
        text=True,
        timeout=JOB_TIMEOUT_SECONDS,
    )
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout.strip().splitlines()[-1])
