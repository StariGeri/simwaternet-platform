"""User management: admin only."""

from __future__ import annotations

import pytest

from client import login, register


def test_admin_lists_users_without_password_hashes(admin, owner):
    resp = admin.api.get("/api/users")
    assert resp.status_code == 200
    users = {u["email"]: u for u in resp.json()}
    assert users[admin.email]["role"] == "admin"
    assert users[owner.email]["role"] == "operator"
    assert all("password_hash" not in u and "password" not in u for u in users.values())


@pytest.mark.parametrize("actor", ["owner", "stranger_viewer"], indirect=True)
def test_non_admins_cannot_list_users(actor):
    assert actor.api.get("/api/users").status_code == 403


@pytest.mark.parametrize("actor", ["owner", "stranger_viewer"], indirect=True)
def test_non_admins_cannot_change_roles(actor, anon):
    target = register(anon)
    resp = actor.api.patch(f"/api/users/{target.id}/role", json={"role": "admin"})
    assert resp.status_code == 403
    assert login(anon, target.email, target.password).role == "viewer"


def test_admin_changes_a_role_and_it_applies_from_the_next_token(anon, admin):
    account = register(anon)
    assert account.api.post("/api/cities/generate", json={}).status_code == 403  # viewers are read-only

    resp = admin.api.patch(f"/api/users/{account.id}/role", json={"role": "operator"})
    assert resp.status_code == 200
    assert resp.json()["role"] == "operator"

    # a refreshed token carries the new role, no new login needed
    renewed = anon.post("/api/auth/refresh", json={"refresh_token": account.refresh_token}).json()
    assert renewed["user"]["role"] == "operator"
    as_operator = anon.with_token(renewed["access_token"])
    assert as_operator.get("/api/auth/validate").json()["role"] == "operator"
    # past the viewer write guard now: the request is rejected for its empty name instead
    assert as_operator.post("/api/cities/generate", json={}).status_code == 400


def test_admin_cannot_change_their_own_role(admin):
    resp = admin.api.patch(f"/api/users/{admin.id}/role", json={"role": "viewer"})
    assert resp.status_code == 403


def test_role_change_validates_the_role_and_the_user(anon, admin):
    account = register(anon)
    assert admin.api.patch(f"/api/users/{account.id}/role", json={"role": "superuser"}).status_code == 400
    assert admin.api.patch("/api/users/99999999/role", json={"role": "viewer"}).status_code == 404
    assert admin.api.patch("/api/users/not-a-number/role", json={"role": "viewer"}).status_code == 400
