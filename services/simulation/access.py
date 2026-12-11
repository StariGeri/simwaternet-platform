"""Who may see and run what.

The rules mirror the city service (services/city/internal/city/service.go):

| role     | view a city's jobs and results | run a simulation | generate a city |
|----------|--------------------------------|------------------|-----------------|
| admin    | every city                     | every city       | yes             |
| operator | cities owned or shared         | cities owned     | yes             |
| viewer   | cities shared                  | never            | no              |

The caller's identity comes from the X-User-* headers, which only the gateway
can set: it strips them from incoming requests and adds them back after
verifying the access token.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Header, HTTPException
from sqlalchemy import exists
from sqlalchemy.orm import Session

from models import City, CityShare, SimulationJob

ADMIN = "admin"
OPERATOR = "operator"
VIEWER = "viewer"
ROLES = {ADMIN, OPERATOR, VIEWER}


@dataclass(frozen=True)
class CurrentUser:
    id: int
    role: str


def get_current_user(
    x_user_id: str = Header(...),
    x_user_role: str | None = Header(None),
) -> CurrentUser:
    try:
        user_id = int(x_user_id)
    except ValueError:
        raise HTTPException(status_code=401, detail="Unauthorized")
    # An unknown or missing role gets the least privilege, never the most.
    role = x_user_role if x_user_role in ROLES else VIEWER
    return CurrentUser(id=user_id, role=role)


def _owns(db: Session, user: CurrentUser, city_id: int) -> bool:
    return db.query(
        exists().where(City.id == city_id, City.owner_id == user.id)
    ).scalar()


def _shared_with(db: Session, user: CurrentUser, city_id: int) -> bool:
    return db.query(
        exists().where(CityShare.city_id == city_id, CityShare.user_id == user.id)
    ).scalar()


def can_view_city(db: Session, user: CurrentUser, city_id: int) -> bool:
    if user.role == ADMIN:
        return db.query(exists().where(City.id == city_id)).scalar()
    if user.role == OPERATOR:
        return _owns(db, user, city_id) or _shared_with(db, user, city_id)
    return _shared_with(db, user, city_id)


def can_run_simulation(db: Session, user: CurrentUser, city_id: int) -> bool:
    if user.role == ADMIN:
        return db.query(exists().where(City.id == city_id)).scalar()
    if user.role == OPERATOR:
        return _owns(db, user, city_id)
    return False


def can_generate_city(user: CurrentUser) -> bool:
    return user.role in (ADMIN, OPERATOR)


def can_view_job(db: Session, user: CurrentUser, job: SimulationJob) -> bool:
    if user.role == ADMIN:
        return True
    # The submitter can always follow their own job. This is the only link to
    # a generation job that has not produced a city yet.
    if job.created_by is not None and job.created_by == user.id:
        return True
    if job.city_id is not None:
        return can_view_city(db, user, job.city_id)
    return False
