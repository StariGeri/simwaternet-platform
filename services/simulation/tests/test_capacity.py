"""The limit on requests in progress, without a server or a database."""

from __future__ import annotations

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from capacity import HEALTH_PATH, STUCK_AFTER_SECONDS, RefuseBeyondCapacity, Slots  # noqa: E402


class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


class App:
    """An application whose requests stay in progress until they are released."""

    def __init__(self):
        self.entered = 0
        self.release = asyncio.Event()

    async def __call__(self, scope, receive, send):
        self.entered += 1
        if scope["path"] != HEALTH_PATH:
            await self.release.wait()
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})


async def request(middleware, path="/jobs") -> dict:
    """Send one request through the middleware; the status and headers of its answer."""
    answer: dict = {}

    async def send(message):
        if message["type"] == "http.response.start":
            answer["status"] = message["status"]
            answer["headers"] = dict(message["headers"])

    await middleware({"type": "http", "path": path}, None, send)
    return answer


async def in_progress(middleware, count) -> list[asyncio.Task]:
    tasks = [asyncio.create_task(request(middleware)) for _ in range(count)]
    await asyncio.sleep(0)  # let them reach the application
    return tasks


def test_requests_up_to_the_limit_are_let_in_and_the_next_one_is_refused_at_once():
    async def scenario():
        app = App()
        middleware = RefuseBeyondCapacity(app, Slots(limit=3))
        held = await in_progress(middleware, 3)

        refused = await request(middleware)
        assert refused["status"] == 503
        assert refused["headers"][b"retry-after"] == b"1"
        assert app.entered == 3, "a refused request must not reach the application"

        app.release.set()
        assert [answer["status"] for answer in await asyncio.gather(*held)] == [200, 200, 200]

    asyncio.run(scenario())


def test_a_slot_is_free_again_when_its_request_has_finished_or_failed():
    async def scenario():
        slots = Slots(limit=1)

        async def failing(scope, receive, send):
            raise RuntimeError("the request failed")

        try:
            await request(RefuseBeyondCapacity(failing, slots))
        except RuntimeError:
            pass
        assert slots.in_progress == 0

        app = App()
        app.release.set()
        middleware = RefuseBeyondCapacity(app, slots)
        assert (await request(middleware))["status"] == 200
        assert (await request(middleware))["status"] == 200

    asyncio.run(scenario())


def test_the_health_check_is_answered_at_capacity_and_takes_no_slot():
    async def scenario():
        app = App()
        slots = Slots(limit=2)
        middleware = RefuseBeyondCapacity(app, slots)
        held = await in_progress(middleware, 2)

        assert (await request(middleware, HEALTH_PATH))["status"] == 200
        assert slots.in_progress == 2

        app.release.set()
        await asyncio.gather(*held)

    asyncio.run(scenario())


def test_a_copy_is_stuck_only_when_every_slot_is_taken_and_none_comes_back():
    clock = Clock()
    slots = Slots(limit=2, clock=clock)

    # idle for a long time: not stuck
    clock.now += 10 * STUCK_AFTER_SECONDS
    assert not slots.stuck()

    # one slot free for a long time: not stuck
    assert slots.take()
    clock.now += 10 * STUCK_AFTER_SECONDS
    assert not slots.stuck()

    # full after a long idle time: busy, not stuck
    assert slots.take()
    assert not slots.take()
    assert not slots.stuck()
    clock.now += STUCK_AFTER_SECONDS
    assert not slots.stuck()

    # full, and nothing has finished for longer than the limit: stuck
    clock.now += 1
    assert slots.stuck()

    # a request finishes: no longer stuck, also when its slot is taken again
    slots.give_back()
    assert not slots.stuck()
    assert slots.take()
    assert not slots.stuck()
