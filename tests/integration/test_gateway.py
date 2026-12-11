"""The gateway as the single public entry point."""

from __future__ import annotations

import pytest

from client import forge_token, unsigned_token


@pytest.mark.parametrize(
    "method, path",
    [
        ("GET", "/api/cities/list"),
        ("GET", "/api/cities/1"),
        ("POST", "/api/cities/generate"),
        ("GET", "/api/simulation/jobs?city_id=1"),
        ("POST", "/api/simulation/jobs/simulate"),
        ("GET", "/api/users"),
    ],
)
def test_protected_routes_need_a_token(anon, method, path):
    resp = anon.request(method, path)
    assert resp.status_code == 401


def test_token_with_rewritten_role_is_rejected(anon, stranger_viewer):
    """Changing the role inside a token breaks its signature."""
    forged = forge_token(stranger_viewer.api.token, role="admin")
    assert anon.with_token(forged).get("/api/users").status_code == 401


def test_unsigned_token_is_rejected(anon, admin):
    assert anon.with_token(unsigned_token(admin.api.token)).get("/api/users").status_code == 401


# --- identity comes from the token, never from client headers ---------------


def test_spoofed_role_header_does_not_grant_admin(stranger_viewer):
    resp = stranger_viewer.api.get("/api/users", headers={"X-User-Role": "admin"})
    assert resp.status_code == 403


def test_spoofed_role_header_does_not_lift_the_viewer_write_guard(stranger_viewer):
    resp = stranger_viewer.api.post(
        "/api/cities/generate", json={"name": "spoofed"}, headers={"X-User-Role": "operator"}
    )
    assert resp.status_code == 403


def test_spoofed_user_id_header_does_not_grant_access_to_a_city(stranger_operator, owner, city):
    resp = stranger_operator.api.get(
        f"/api/cities/{city['id']}", headers={"X-User-ID": str(owner.id), "X-User-Role": "admin"}
    )
    assert resp.status_code == 404
