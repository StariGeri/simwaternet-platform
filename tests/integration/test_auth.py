"""Registration, login and the token lifecycle."""

from __future__ import annotations

from client import login, register, unique


def test_register_creates_a_viewer_and_logs_them_in(anon):
    email = f"{unique('new')}@integration.test"
    resp = anon.post("/api/auth/register", json={"email": email, "password": "s3cret-pass"})
    assert resp.status_code == 201

    body = resp.json()
    assert body["user"]["email"] == email
    assert body["user"]["role"] == "viewer"
    assert "password_hash" not in body["user"]
    assert body["access_token"] and body["refresh_token"]

    # the token works right away
    assert anon.with_token(body["access_token"]).get("/api/cities/list").status_code == 200


def test_register_ignores_a_requested_role(anon):
    """Nobody can sign up as admin, whatever the request body says."""
    email = f"{unique('wannabe')}@integration.test"
    resp = anon.post("/api/auth/register", json={"email": email, "password": "s3cret-pass", "role": "admin"})
    assert resp.status_code == 201
    assert resp.json()["user"]["role"] == "viewer"
    assert login(anon, email, "s3cret-pass").role == "viewer"


def test_register_rejects_a_duplicate_email(anon):
    account = register(anon)
    resp = anon.post("/api/auth/register", json={"email": account.email, "password": "another-pass"})
    assert resp.status_code == 409


def test_login_returns_tokens_and_the_user(anon):
    account = register(anon)
    resp = anon.post("/api/auth/login", json={"email": account.email, "password": account.password})
    assert resp.status_code == 200
    body = resp.json()
    assert body["user"]["id"] == account.id
    assert body["access_token"] and body["refresh_token"]


def test_login_rejects_wrong_credentials(anon):
    account = register(anon)
    wrong_password = anon.post("/api/auth/login", json={"email": account.email, "password": "wrong"})
    unknown_user = anon.post("/api/auth/login", json={"email": "nobody@integration.test", "password": "wrong"})
    assert wrong_password.status_code == 401
    assert unknown_user.status_code == 401
    # the two cases are indistinguishable, so emails cannot be enumerated
    assert wrong_password.json() == unknown_user.json()


def test_refresh_rotates_the_refresh_token(anon):
    account = register(anon)

    first = anon.post("/api/auth/refresh", json={"refresh_token": account.refresh_token})
    assert first.status_code == 200
    renewed = first.json()
    assert renewed["refresh_token"] != account.refresh_token
    assert anon.with_token(renewed["access_token"]).get("/api/cities/list").status_code == 200

    # a refresh token is single use
    replay = anon.post("/api/auth/refresh", json={"refresh_token": account.refresh_token})
    assert replay.status_code == 401

    # the new one continues the chain
    second = anon.post("/api/auth/refresh", json={"refresh_token": renewed["refresh_token"]})
    assert second.status_code == 200


def test_logout_revokes_the_refresh_token(anon):
    account = register(anon)
    assert anon.post("/api/auth/logout", json={"refresh_token": account.refresh_token}).status_code == 204
    assert anon.post("/api/auth/refresh", json={"refresh_token": account.refresh_token}).status_code == 401
