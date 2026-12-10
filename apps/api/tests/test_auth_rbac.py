from __future__ import annotations

import pytest
from workforce_api.db import D1Client
from tests.conftest import login_as


@pytest.mark.anyio
async def test_login_csrf_lockout_and_logout(client):
    bad = await client.post("/api/v1/auth/login", json={"email": "employee@workforce.demo", "password": "wrong"})
    assert bad.status_code == 401

    ok = await client.post("/api/v1/auth/login", json={"email": "employee@workforce.demo", "password": "DemoPass!2026"})
    assert ok.status_code == 200
    assert "private, no-store" in ok.headers["cache-control"]
    csrf = ok.json()["csrf_token"]

    # Mutating without CSRF must fail 403
    no_csrf = await client.post("/api/v1/auth/logout", headers={"Origin": "http://testserver"})
    assert no_csrf.status_code == 403

    # Mutating with CSRF + matching Origin succeeds and revokes session
    out = await client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf, "Origin": "http://testserver"})
    assert out.status_code == 200

    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 401


@pytest.mark.anyio
async def test_login_rate_limit_lockout(client):
    for _ in range(5):
        r = await client.post("/api/v1/auth/login", json={"email": "teammate@workforce.demo", "password": "bad"})
        assert r.status_code == 401
    locked = await client.post("/api/v1/auth/login", json={"email": "teammate@workforce.demo", "password": "DemoPass!2026"})
    assert locked.status_code == 429


@pytest.mark.anyio
async def test_directory_rbac_and_archive_revokes_session(client, env):
    emp_csrf = await login_as(client, "employee@workforce.demo")
    dir_resp = await client.get("/api/v1/people/employees")
    assert dir_resp.status_code == 200
    assert dir_resp.json()["total"] == 17  # active only

    # Employee cannot archive or update roles
    forbidden = await client.post(
        "/api/v1/people/employees/emp_vikram/archive",
        headers={"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"},
    )
    assert forbidden.status_code == 403

    # Create an active session for kabir, then archive kabir as HR -> kabir session must be revoked
    await login_as(client, "kabir@workforce.demo")
    kabir_cookie = client.cookies.get("wf_session")
    assert kabir_cookie

    hr_csrf = await login_as(client, "hr@workforce.demo")
    arch = await client.post(
        "/api/v1/people/employees/emp_kabir/archive",
        headers={"X-CSRF-Token": hr_csrf, "Origin": "http://testserver"},
    )
    assert arch.status_code == 200
    assert arch.json()["status"] == "archived"

    # Verify old kabir session token is revoked
    client.cookies.set("wf_session", kabir_cookie)
    assert (await client.get("/api/v1/auth/me")).status_code == 401

    # Verify historical tasks for kabir remain intact
    db = D1Client(env.DB)
    task = await db.fetch_one("SELECT id, owner_id FROM tasks WHERE owner_id = 'emp_kabir'")
    assert task is not None
