"""Shared fixtures: the cast of users and the data they work on.

The cast is created once per test run:

| fixture           | role     | relation to `city`        |
|-------------------|----------|---------------------------|
| admin             | admin    | none (sees everything)    |
| owner             | operator | generated it              |
| shared_operator   | operator | it is shared with them    |
| stranger_operator | operator | none                      |
| shared_viewer     | viewer   | it is shared with them    |
| stranger_viewer   | viewer   | none                      |
"""

from __future__ import annotations

import os
import shlex
import time

import pytest
import requests

from client import Account, Api, create_account, generate_city, login, run_simulation

GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://localhost:18080")
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "admin@simiem.local")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin123")
STARTUP_TIMEOUT_SECONDS = 120


@pytest.fixture(scope="session")
def anon() -> Api:
    """A client without a token, once the stack answers."""
    api = Api(GATEWAY_URL)
    deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
    while True:
        try:
            if api.get("/health").status_code == 200:
                return api
        except requests.ConnectionError:
            pass
        if time.monotonic() > deadline:
            pytest.exit(f"gateway at {GATEWAY_URL} did not become healthy", returncode=2)
        time.sleep(1)


@pytest.fixture(scope="session")
def admin(anon: Api) -> Account:
    return login(anon, ADMIN_EMAIL, ADMIN_PASSWORD)


@pytest.fixture(scope="session")
def owner(anon: Api, admin: Account) -> Account:
    return create_account(anon, admin, "operator")


@pytest.fixture(scope="session")
def shared_operator(anon: Api, admin: Account) -> Account:
    return create_account(anon, admin, "operator")


@pytest.fixture(scope="session")
def stranger_operator(anon: Api, admin: Account) -> Account:
    return create_account(anon, admin, "operator")


@pytest.fixture(scope="session")
def shared_viewer(anon: Api, admin: Account) -> Account:
    return create_account(anon, admin, "viewer")


@pytest.fixture(scope="session")
def stranger_viewer(anon: Api, admin: Account) -> Account:
    return create_account(anon, admin, "viewer")


@pytest.fixture(scope="session")
def city(owner: Account, shared_operator: Account, shared_viewer: Account) -> dict:
    """A generated city owned by `owner` and shared with the two shared users."""
    detail = generate_city(owner.api)
    for account in (shared_operator, shared_viewer):
        resp = owner.api.post(f"/api/cities/{detail['id']}/shares", json={"email": account.email})
        assert resp.status_code == 201, resp.text
    return detail


@pytest.fixture(scope="session")
def weekday_run(owner: Account, city: dict) -> dict:
    """A finished weekday simulation on `city`."""
    return run_simulation(owner.api, city["id"], day_type="weekday")


@pytest.fixture(scope="session")
def weekend_run(owner: Account, city: dict, weekday_run: dict) -> dict:
    """A finished weekend simulation on the same city, run after the weekday one."""
    return run_simulation(owner.api, city["id"], day_type="weekend")


@pytest.fixture(scope="session")
def worker() -> list[str]:
    """The command that runs a program inside a simulation worker.

    For the tests that recreate what only a failure leaves behind, such as a
    worker lost at the worst moment. run.sh sets it to a docker exec,
    infra/k8s/verify.sh to a kubectl exec.
    """
    command = os.environ.get("WORKER_EXEC")
    if not command:
        pytest.fail("WORKER_EXEC is not set: run the tests with tests/integration/run.sh or infra/k8s/verify.sh")
    return shlex.split(command)


@pytest.fixture()
def actor(request) -> Account:
    """Resolve a member of the cast by fixture name, for parametrized role tests."""
    return request.getfixturevalue(request.param)
