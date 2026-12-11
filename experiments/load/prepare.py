"""Prepares what a request load test works on, before anything is measured.

Creates the accounts, one city with its water network and one finished
simulation, logs every account in, and writes it all to a file the load script
reads. Doing this as a separate step keeps its own load (password hashing
above all) out of the measurement.

    python prepare.py <data.json> [number of accounts]

Reaches the API through GATEWAY_URL.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests" / "integration"))
from client import Api, create_account, generate_city, login, run_simulation  # noqa: E402

GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://localhost:18080")


def main() -> None:
    target, count = Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 20
    anon = Api(GATEWAY_URL)
    admin = login(anon, os.environ.get("ADMIN_EMAIL", "admin@simiem.local"), os.environ.get("ADMIN_PASSWORD", "admin123"))

    owner = create_account(anon, admin, "operator")
    city = generate_city(owner.api, "load")
    job = run_simulation(owner.api, city["id"])

    accounts = [owner] + [create_account(anon, admin, "viewer") for _ in range(count - 1)]
    for account in accounts[1:]:
        shared = owner.api.post(f"/api/cities/{city['id']}/shares", json={"email": account.email})
        assert shared.status_code == 201, shared.text

    # Sessions for the read scenario. Access tokens last 15 minutes, which
    # bounds the length of a run.
    sessions = [login(anon, account.email, account.password) for account in accounts]
    target.write_text(json.dumps({
        "cityId": city["id"],
        "jobId": job["job_id"],
        "accounts": [{"email": a.email, "password": a.password} for a in accounts],
        "tokens": [s.api.token for s in sessions],
    }))
    print(f"    prepared {count} accounts, city {city['id']}, one finished simulation")


if __name__ == "__main__":
    main()
