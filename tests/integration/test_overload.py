"""Work beyond the capacity of the simulation API is refused, not suffered.

Without a limit on the requests it works on at once, one burst like the one
below locked the service up: no request was answered, the health check
neither, for minutes after the burst (services/simulation/capacity.py).
"""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor

import pytest
import requests

# Far more than the service works on at once
BURST = 400
# What a request of the burst may take. The service itself needs milliseconds
# for a served request and less for a refused one, the rest is this machine
# opening 400 connections at once.
BURST_TIME_LIMIT_SECONDS = 15


@pytest.mark.burst
def test_a_burst_far_beyond_capacity_is_answered_at_once_and_leaves_the_service_working(owner, city):
    url = f"{owner.api.gateway_url}/api/simulation/jobs?city_id={city['id']}"
    headers = {"Authorization": f"Bearer {owner.api.token}"}

    def one(_) -> tuple[int | str, float, str | None]:
        started = time.monotonic()
        try:
            resp = requests.get(url, headers=headers, timeout=BURST_TIME_LIMIT_SECONDS)
            return resp.status_code, time.monotonic() - started, resp.headers.get("Retry-After")
        except requests.RequestException as error:
            return type(error).__name__, time.monotonic() - started, None

    with ThreadPoolExecutor(max_workers=BURST) as pool:
        answers = list(pool.map(one, range(BURST)))

    outcomes: dict[int | str, int] = {}
    for status, _, _ in answers:
        outcomes[status] = outcomes.get(status, 0) + 1

    # every request got one of two answers: served, or told to come again
    assert set(outcomes) <= {200, 503}, f"a request ended in neither 200 nor 503: {outcomes}"
    assert outcomes.get(200, 0) > 0, f"no request of the burst was served: {outcomes}"
    assert all(retry_after == "1" for status, _, retry_after in answers if status == 503), (
        "a refusal has to say when to come again"
    )

    # and the burst left nothing behind: the next request is served like any other
    started = time.monotonic()
    after = owner.api.get(f"/api/simulation/jobs?city_id={city['id']}", timeout=5)
    assert after.status_code == 200, f"after the burst: {after.status_code} {after.text}"
    assert time.monotonic() - started < 2
