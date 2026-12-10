from __future__ import annotations

import pytest
from workforce_api.db import D1Client
from tests.conftest import login_as


@pytest.mark.anyio
async def test_concurrent_decision_and_self_approval_blocked(client, env):
    emp_csrf = await login_as(client, "employee@workforce.demo")
    emp_headers = {"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"}
    lv = await client.post(
        "/api/v1/leave/requests",
        json={"leave_type": "annual", "start_date": "2026-12-21", "end_date": "2026-12-21"},
        headers=emp_headers,
    )
    req_id = lv.json()["request_id"]

    # Self-approval rejected
    self_dec = await client.post(
        f"/api/v1/requests/{req_id}/decide",
        json={"action": "approve", "expected_version": 1},
        headers=emp_headers,
    )
    assert self_dec.status_code == 403

    # First approval succeeds; second concurrent decision with same version returns 409
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    mgr_headers = {"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"}
    d1 = await client.post(
        f"/api/v1/requests/{req_id}/decide",
        json={"action": "approve", "expected_version": 1},
        headers=mgr_headers,
    )
    assert d1.status_code == 200

    d2 = await client.post(
        f"/api/v1/requests/{req_id}/decide",
        json={"action": "reject", "expected_version": 1},
        headers=mgr_headers,
    )
    assert d2.status_code == 409

    db = D1Client(env.DB)
    decs = await db.fetch_all("SELECT * FROM request_decisions WHERE request_id = ?", (req_id,))
    assert len(decs) == 1


@pytest.mark.anyio
async def test_attendance_correction_and_stale_swap_rejection(client, env):
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    mgr_headers = {"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"}

    # Approve seeded attendance correction req_att_1
    corr = await client.post(
        "/api/v1/requests/req_att_1/decide",
        json={"action": "approve", "comment": "Verified exit log", "expected_version": 1},
        headers=mgr_headers,
    )
    assert corr.status_code == 200
    db = D1Client(env.DB)
    att = await db.fetch_one("SELECT status, clock_out_utc FROM attendance_days WHERE id = 'att_2'")
    assert att["status"] == "corrected"
    assert att["clock_out_utc"] == "2026-12-08T13:15:00Z"

    # Propose swap between sh_9 (Aarav Dec 21) and sh_10 (Diya Dec 22)
    emp_csrf = await login_as(client, "employee@workforce.demo")
    emp_headers = {"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"}
    sw = await client.post(
        "/api/v1/swaps",
        json={"proposer_shift_id": "sh_9", "target_shift_id": "sh_10"},
        headers=emp_headers,
    )
    assert sw.status_code == 201
    swap_id = sw.json()["request_id"]

    # Diya accepts
    diya_csrf = await login_as(client, "teammate@workforce.demo")
    diya_headers = {"X-CSRF-Token": diya_csrf, "Origin": "http://testserver"}
    acc = await client.post(f"/api/v1/swaps/{swap_id}/accept", headers=diya_headers)
    assert acc.status_code == 200

    # Manager edits sh_9 -> makes pending swap stale
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    mgr_headers = {"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"}
    await client.put(
        "/api/v1/work/shifts/sh_9",
        json={"local_date": "2026-12-21", "start_time": "10:00", "end_time": "19:00", "work_mode": "remote"},
        headers=mgr_headers,
    )
    stale = await client.post(
        f"/api/v1/requests/{swap_id}/decide",
        json={"action": "approve", "expected_version": 2},
        headers=mgr_headers,
    )
    assert stale.status_code == 409

    # Valid swap on sh_5 (Aarav Dec 18) and sh_6 (Diya Dec 18) same-day swap succeeds atomically
    emp_csrf = await login_as(client, "employee@workforce.demo")
    sw2 = await client.post(
        "/api/v1/swaps",
        json={"proposer_shift_id": "sh_5", "target_shift_id": "sh_6"},
        headers={"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"},
    )
    swap2_id = sw2.json()["request_id"]
    diya_csrf = await login_as(client, "teammate@workforce.demo")
    await client.post(f"/api/v1/swaps/{swap2_id}/accept", headers={"X-CSRF-Token": diya_csrf, "Origin": "http://testserver"})
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    ok_swap = await client.post(
        f"/api/v1/requests/{swap2_id}/decide",
        json={"action": "approve", "expected_version": 2},
        headers={"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"},
    )
    assert ok_swap.status_code == 200
