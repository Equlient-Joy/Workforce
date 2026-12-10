from __future__ import annotations

import pytest
from tests.conftest import login_as


@pytest.mark.anyio
async def test_task_lifecycle_and_mention_notification(client):
    csrf = await login_as(client, "employee@workforce.demo")
    headers = {"X-CSRF-Token": csrf, "Origin": "http://testserver"}

    created = await client.post(
        "/api/v1/work/tasks",
        json={
            "project_id": "proj_platform",
            "team_id": "team_eng",
            "title": "Verify D1 query count",
            "owner_id": "emp_aarav",
            "priority": "high",
            "due_date": "2026-12-16",
        },
        headers=headers,
    )
    assert created.status_code == 201
    tid = created.json()["id"]

    upd = await client.patch(
        f"/api/v1/work/tasks/{tid}",
        json={"status": "in_progress", "expected_version": 1},
        headers=headers,
    )
    assert upd.status_code == 200
    assert upd.json()["version"] == 2

    # Optimistic conflict on stale version
    stale = await client.patch(
        f"/api/v1/work/tasks/{tid}",
        json={"status": "done", "expected_version": 1},
        headers=headers,
    )
    assert stale.status_code == 409

    # Comment with @mention notifies teammate
    com = await client.post(
        f"/api/v1/work/tasks/{tid}/comments",
        json={"body": "Can @emp_diya review this query plan?"},
        headers=headers,
    )
    assert com.status_code == 201
    assert "emp_diya" in com.json()["mentioned_employee_ids"]

    await login_as(client, "teammate@workforce.demo")
    notifs = await client.get("/api/v1/notifications")
    assert any(tid in n["link_path"] for n in notifs.json()["items"])

    # Overdue filter check
    overdue = await client.get("/api/v1/work/tasks?overdue=true")
    assert any(t["id"] == "task_5" for t in overdue.json()["items"])


@pytest.mark.anyio
async def test_clock_in_out_leave_impact_privacy_and_hr_cancel(client):
    csrf = await login_as(client, "employee@workforce.demo")
    headers = {"X-CSRF-Token": csrf, "Origin": "http://testserver"}

    ci = await client.post("/api/v1/attendance/clock-in", json={"work_mode": "office"}, headers=headers)
    assert ci.status_code == 201
    co = await client.post("/api/v1/attendance/clock-out", headers=headers)
    assert co.status_code == 200
    assert co.json()["status"] == "complete"

    # Missing attendance includes 2026-12-08
    att = await client.get("/api/v1/attendance/days?date_from=2026-12-07&date_to=2026-12-11")
    assert "2026-12-08" in att.json()["missing_dates"]

    # Request Friday 2026-12-18 off (overlaps Kabir + creates coverage gap + impacts task_2)
    lv = await client.post(
        "/api/v1/leave/requests",
        json={"leave_type": "annual", "start_date": "2026-12-18", "end_date": "2026-12-18", "private_note": "Medical checkup"},
        headers=headers,
    )
    assert lv.status_code == 201
    req_id = lv.json()["request_id"]
    assert lv.json()["days_charged"] == 1

    # Duplicate/overlapping leave returns 409
    dup = await client.post(
        "/api/v1/leave/requests",
        json={"leave_type": "annual", "start_date": "2026-12-18", "end_date": "2026-12-18"},
        headers=headers,
    )
    assert dup.status_code == 409

    # Over-balance returns 422
    over = await client.post(
        "/api/v1/leave/requests",
        json={"leave_type": "sick", "start_date": "2026-12-21", "end_date": "2027-01-20"},
        headers=headers,
    )
    assert over.status_code == 422

    # Manager checks impact & cannot see private_note
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    mgr_headers = {"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"}
    imp = await client.get(f"/api/v1/leave/requests/{req_id}/impact")
    assert imp.status_code == 200
    assert imp.json()["causes_coverage_gap"] is True
    assert any(a["employee_id"] == "emp_kabir" for a in imp.json()["overlapping_absences"])
    assert any(t["id"] == "task_2" for t in imp.json()["at_risk_tasks"])

    req_detail = await client.get(f"/api/v1/requests/{req_id}")
    assert req_detail.json()["detail"]["private_note"] is None

    # Manager approves
    dec = await client.post(
        f"/api/v1/requests/{req_id}/decide",
        json={"action": "approve", "comment": "Covered", "expected_version": 1},
        headers=mgr_headers,
    )
    assert dec.status_code == 200

    # HR sees private_note and can cancel before start_date restoring balance
    hr_csrf = await login_as(client, "hr@workforce.demo")
    hr_headers = {"X-CSRF-Token": hr_csrf, "Origin": "http://testserver"}
    hr_detail = await client.get(f"/api/v1/requests/{req_id}")
    assert hr_detail.json()["detail"]["private_note"] == "Medical checkup"

    bal_before = await client.get("/api/v1/leave/balances?employee_id=emp_aarav")
    used_before = next(b["used_days"] for b in bal_before.json()["items"] if b["leave_type"] == "annual")

    cancel = await client.post(f"/api/v1/leave/requests/{req_id}/cancel", headers=hr_headers)
    assert cancel.status_code == 200
    bal_after = await client.get("/api/v1/leave/balances?employee_id=emp_aarav")
    used_after = next(b["used_days"] for b in bal_after.json()["items"] if b["leave_type"] == "annual")
    assert used_after == used_before - 1
