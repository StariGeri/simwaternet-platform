"""How many requests this service works on at once, and what happens beyond that.

Without a limit the service takes on every request it is sent, and far beyond
its capacity it locks up: a request needs a thread and a database connection,
there are more threads than connections, and a request that holds a connection
has to wait for a thread once more before it gives the connection back. With
all threads waiting for a connection, nothing moves. That was measured: one
burst of 400 requests, and no request was answered for five minutes
(measurements/2026-11-15-digitalocean).

So the service works on a fixed number of requests at once and refuses the
rest immediately with 503. The database pools are exactly that large (db.py),
and there are more threads than that, so a request that was let in never
waits for a connection or a thread, only for the database itself. A refused
request costs next to nothing and tells its sender to come again, where a
queued one would be answered long after its sender gave up.
"""

from __future__ import annotations

import os
import time

# The same number of database connections a copy of this service could open
# before the limit existed, so the databases are asked for no more than before.
MAX_REQUESTS_IN_PROGRESS = int(os.environ.get("MAX_REQUESTS_IN_PROGRESS", "15"))

# Every slot taken and no request finished for this long: the copy is stuck,
# not busy. A busy copy finishes requests all the time.
STUCK_AFTER_SECONDS = 30

HEALTH_PATH = "/health"

_REFUSAL = b'{"detail":"The service is at capacity. Try again in a moment."}'
_REFUSAL_HEADERS = [
    (b"content-type", b"application/json"),
    (b"content-length", str(len(_REFUSAL)).encode()),
    (b"retry-after", b"1"),
]


class Slots:
    """The requests in progress. Only ever touched from the event loop."""

    def __init__(self, limit: int = MAX_REQUESTS_IN_PROGRESS, clock=time.monotonic):
        self.limit = limit
        self.in_progress = 0
        self._clock = clock
        self._last_change = clock()

    def take(self) -> bool:
        if self.in_progress >= self.limit:
            return False
        self.in_progress += 1
        self._last_change = self._clock()
        return True

    def give_back(self) -> None:
        self.in_progress -= 1
        self._last_change = self._clock()

    def stuck(self) -> bool:
        """No free slot, and none was given back for a while.

        This is what the health check reports. The check is answered by the
        event loop and takes no slot, so a copy at capacity still answers it
        and is not restarted for being busy. But a check that is answered
        whatever happens to the requests would call a copy healthy that
        serves nothing, and that was measured too: such a copy stayed in
        service for a quarter of an hour without answering one request. So
        the check looks at the requests: as long as they finish, the copy is
        healthy, and when they have stopped finishing, it says so and
        Kubernetes replaces the copy.
        """
        return self.in_progress >= self.limit and self._clock() - self._last_change > STUCK_AFTER_SECONDS


class RefuseBeyondCapacity:
    """ASGI middleware: lets a request in if a slot is free, refuses it otherwise."""

    def __init__(self, app, slots: Slots):
        self.app = app
        self.slots = slots

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] == HEALTH_PATH:
            await self.app(scope, receive, send)
            return

        if not self.slots.take():
            await send({"type": "http.response.start", "status": 503, "headers": _REFUSAL_HEADERS})
            await send({"type": "http.response.body", "body": _REFUSAL})
            return

        try:
            # Returns when the response has been sent and the database
            # sessions of the request are closed.
            await self.app(scope, receive, send)
        finally:
            self.slots.give_back()
