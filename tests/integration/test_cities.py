"""Cities: generation, the stored network, visibility, sharing and deletion."""

from __future__ import annotations

import pytest

from client import DEFAULT_SEED, generate_city, register, run_in_worker, run_simulation, unique, wait_for_job

# Who can see the shared session city.
CAN_VIEW = ["admin", "owner", "shared_operator", "shared_viewer"]
CANNOT_VIEW = ["stranger_operator", "stranger_viewer"]


# --- generation --------------------------------------------------------------


def test_generation_is_accepted_as_a_background_job(owner):
    name = unique("background")
    resp = owner.api.post("/api/cities/generate", json={"name": name})
    assert resp.status_code == 202
    job = resp.json()
    assert job["type"] == "generate"
    assert job["status"] == "queued"
    assert job["city_id"] is None  # the city does not exist yet
    # what was asked for, so that the page can show the city by its name meanwhile
    assert job["params"] == {"name": name, "template": "default", "seed": None, "width": 1000, "height": 1000}


def test_an_owner_cannot_give_two_cities_the_same_name(owner, city):
    resp = owner.api.post("/api/cities/generate", json={"name": city["name"]})
    assert resp.status_code == 409
    assert resp.json() == {"error": "A city with this name already exists"}


def test_another_user_may_use_a_name_that_is_taken_by_someone_else(stranger_operator, city):
    # A refusal here would tell the stranger that someone else has a city of
    # this name, and stop them from using a name for no reason of their own.
    resp = stranger_operator.api.post("/api/cities/generate", json={"name": city["name"], "seed": DEFAULT_SEED})
    assert resp.status_code == 202, resp.text
    job = wait_for_job(stranger_operator.api, resp.json()["job_id"])
    assert job["status"] == "finished", job

    namesake = stranger_operator.api.get(f"/api/cities/{job['city_id']}").json()
    assert (namesake["name"], namesake["owner_id"]) == (city["name"], stranger_operator.id)
    assert namesake["id"] != city["id"]


def cities_named(api, name: str) -> list[dict]:
    resp = api.get("/api/cities/list")
    assert resp.status_code == 200, resp.text
    return [c for c in resp.json() if c["name"] == name]


# Runs the generation task of a job again, with the payload the queue carries.
GENERATE_AGAIN = """
import json, sys
from db import PostgresSession
from models import SimulationJob
from worker.tasks import run_generation

job_id, name, owner_id = sys.argv[1], sys.argv[2], int(sys.argv[3])
pg = PostgresSession()
params = pg.query(SimulationJob.params).filter(SimulationJob.id == job_id).scalar()
pg.close()

run_generation(job_id, {**params, "name": name, "owner_id": owner_id})
print(json.dumps({}))
"""


def test_a_finished_generation_that_rq_runs_again_creates_no_second_city(owner, worker):
    # A worker lost after the job was stored as finished, but before rq
    # recorded the job as done in Redis, leaves a job that rq runs again
    # although it ended. Run again, it would hit its own city's name and turn
    # the finished job into a failed one.
    name = unique("once")
    resp = owner.api.post("/api/cities/generate", json={"name": name, "seed": DEFAULT_SEED})
    assert resp.status_code == 202, resp.text
    job = wait_for_job(owner.api, resp.json()["job_id"])
    assert job["status"] == "finished", job

    run_in_worker(worker, GENERATE_AGAIN, job["job_id"], name, owner.id)

    # the same job: still finished, still pointing at its city, not started again
    assert owner.api.get(f"/api/simulation/jobs/{job['job_id']}").json() == job
    assert [c["id"] for c in cities_named(owner.api, name)] == [job["city_id"]]


def test_viewers_cannot_generate(stranger_viewer):
    assert stranger_viewer.api.post("/api/cities/generate", json={"name": "nope"}).status_code == 403


def test_same_seed_gives_the_same_city(owner, city):
    assert city["seed"] == DEFAULT_SEED
    twin = generate_city(owner.api, "twin", seed=DEFAULT_SEED)

    def layout(detail):
        return sorted((road["start"], road["end"]) for road in detail["roads"])

    assert twin["id"] != city["id"]
    assert layout(twin) == layout(city)
    assert len(twin["buildings"]) == len(city["buildings"])


@pytest.mark.parametrize("template", ["historic", "mountain"])
def test_a_terrain_style_builds_a_city_from_any_seed_and_the_same_one_again(owner, template):
    # The roads of these styles follow a terrain drawn from the seed. A large
    # seed once crashed the process generating the city.
    def generate(seed):
        resp = owner.api.post(
            "/api/cities/generate",
            json={"name": unique(template), "template": template, "width": 500, "height": 500, "seed": seed},
        )
        assert resp.status_code == 202, resp.text
        job = wait_for_job(owner.api, resp.json()["job_id"])
        assert job["status"] == "finished", f"seed {seed}: the generation job ended as {job['status']}"
        return owner.api.get(f"/api/cities/{job['city_id']}").json()

    def layout(detail):
        return sorted((road["start"], road["end"]) for road in detail["roads"])

    largest = generate(2**31 - 1)
    assert layout(generate(2**31 - 1)) == layout(largest)
    assert generate(12345)["roads"]


# --- visibility --------------------------------------------------------------


@pytest.mark.parametrize("actor", CAN_VIEW, indirect=True)
def test_city_is_listed_for_those_who_may_see_it(actor, city):
    resp = actor.api.get("/api/cities/list")
    assert resp.status_code == 200
    assert city["id"] in [c["id"] for c in resp.json()]


@pytest.mark.parametrize("actor", CANNOT_VIEW, indirect=True)
def test_city_is_not_listed_for_strangers(actor, city):
    resp = actor.api.get("/api/cities/list")
    assert resp.status_code == 200
    assert city["id"] not in [c["id"] for c in resp.json()]


@pytest.mark.parametrize("actor", CAN_VIEW, indirect=True)
def test_city_detail_is_visible(actor, city):
    resp = actor.api.get(f"/api/cities/{city['id']}")
    assert resp.status_code == 200
    assert resp.json()["name"] == city["name"]


@pytest.mark.parametrize("actor", CANNOT_VIEW, indirect=True)
def test_city_detail_looks_missing_to_strangers(actor, city):
    assert actor.api.get(f"/api/cities/{city['id']}").status_code == 404


# --- editing -----------------------------------------------------------------


def test_owner_edits_a_building(owner, city):
    building = city["buildings"][0]
    resp = owner.api.patch(
        f"/api/cities/{city['id']}/buildings/{building['id']}", json={"area": 123.5, "max_occupants": 7}
    )
    assert resp.status_code == 200
    assert resp.json()["area"] == 123.5

    stored = owner.api.get(f"/api/cities/{city['id']}").json()["buildings"]
    edited = next(b for b in stored if b["id"] == building["id"])
    assert (edited["area"], edited["max_occupants"]) == (123.5, 7)


def test_a_larger_building_uses_more_water(owner):
    """The floor area is what the simulation takes a building's demand from."""
    town = generate_city(owner.api, "areas")

    def water_delivered() -> float:
        job = run_simulation(owner.api, town["id"])
        return owner.api.get(f"/api/simulation/jobs/{job['job_id']}/summary").json()["totals"]["water_delivered_m3"]

    before = water_delivered()
    for building in town["buildings"]:
        resp = owner.api.patch(
            f"/api/cities/{town['id']}/buildings/{building['id']}", json={"area": building["area"] * 10}
        )
        assert resp.status_code == 200
    after = water_delivered()

    # Demand is the area times a consumption per square metre that is drawn
    # for every run within the range of the building's type. Ten times the
    # area therefore gives between 3.75 and 26 times the water.
    assert after > 3 * before


@pytest.mark.parametrize(
    "actor, expected",
    [("shared_operator", 403), ("shared_viewer", 403), ("stranger_operator", 404), ("stranger_viewer", 403)],
    indirect=["actor"],
)
def test_only_owner_and_admin_edit_buildings(actor, expected, city):
    """A share gives read access. It never gives write access."""
    building = city["buildings"][-1]
    resp = actor.api.patch(f"/api/cities/{city['id']}/buildings/{building['id']}", json={"area": 1.0})
    assert resp.status_code == expected


# --- sharing -----------------------------------------------------------------


def test_share_and_unshare_controls_access(anon, owner, city):
    guest = register(anon)
    shares_url = f"/api/cities/{city['id']}/shares"

    assert guest.api.get(f"/api/cities/{city['id']}").status_code == 404

    shared = owner.api.post(shares_url, json={"email": guest.email})
    assert shared.status_code == 201
    assert shared.json() == {"user_id": guest.id, "email": guest.email}
    assert guest.api.get(f"/api/cities/{city['id']}").status_code == 200
    assert guest.email in [s["email"] for s in owner.api.get(shares_url).json()]

    # sharing twice does not create a second entry
    assert owner.api.post(shares_url, json={"email": guest.email}).status_code == 201
    assert [s["email"] for s in owner.api.get(shares_url).json()].count(guest.email) == 1

    assert owner.api.delete(f"{shares_url}/{guest.id}").status_code == 200
    assert guest.api.get(f"/api/cities/{city['id']}").status_code == 404
    assert owner.api.delete(f"{shares_url}/{guest.id}").status_code == 404  # already gone


@pytest.mark.parametrize(
    "actor, expected",
    [("shared_operator", 403), ("shared_viewer", 403), ("stranger_operator", 404), ("stranger_viewer", 403)],
    indirect=["actor"],
)
def test_only_owner_and_admin_manage_shares(anon, actor, expected, city):
    guest = register(anon)
    resp = actor.api.post(f"/api/cities/{city['id']}/shares", json={"email": guest.email})
    assert resp.status_code == expected
    assert guest.api.get(f"/api/cities/{city['id']}").status_code == 404


# --- deletion ----------------------------------------------------------------


@pytest.fixture(scope="module")
def doomed_city(owner, shared_operator):
    """A second city, with a finished simulation, that the deletion tests destroy."""
    detail = generate_city(owner.api, "doomed")
    resp = owner.api.post(f"/api/cities/{detail['id']}/shares", json={"email": shared_operator.email})
    assert resp.status_code == 201
    detail["job"] = run_simulation(owner.api, detail["id"])
    return detail


@pytest.mark.parametrize(
    "actor, expected",
    [("shared_operator", 403), ("stranger_operator", 404), ("stranger_viewer", 403)],
    indirect=["actor"],
)
def test_only_owner_and_admin_delete(actor, expected, owner, doomed_city):
    assert actor.api.delete(f"/api/cities/{doomed_city['id']}").status_code == expected
    assert owner.api.get(f"/api/cities/{doomed_city['id']}").status_code == 200


def test_owner_deletes_a_city_with_everything_that_belongs_to_it(owner, shared_operator, doomed_city):
    city_id, job_id = doomed_city["id"], doomed_city["job"]["job_id"]
    assert owner.api.get(f"/api/simulation/jobs/{job_id}/results").status_code == 200

    assert owner.api.delete(f"/api/cities/{city_id}").status_code == 200

    assert owner.api.get(f"/api/cities/{city_id}").status_code == 404
    assert city_id not in [c["id"] for c in owner.api.get("/api/cities/list").json()]
    assert city_id not in [c["id"] for c in shared_operator.api.get("/api/cities/list").json()]
    # its jobs and results go with it
    assert owner.api.get(f"/api/simulation/jobs?city_id={city_id}").status_code == 404
    assert owner.api.get(f"/api/simulation/jobs/{job_id}/results").status_code == 404
    assert owner.api.delete(f"/api/cities/{city_id}").status_code == 404
