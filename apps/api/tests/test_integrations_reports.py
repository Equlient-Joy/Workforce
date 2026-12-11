from __future__ import annotations

import datetime as dt
import pytest
from workforce_api.jobs import run_scheduled_jobs
from tests.conftest import login_as


@pytest.mark.anyio
async def test_reports_permissions_and_read_only_scenarios(client):
    await login_as(client, "employee@workforce.demo")
    assert (await client.get("/api/v1/reports/payroll-changes")).status_code == 403
    assert (await client.get("/api/v1/reports/bonus-spend")).status_code == 403

    mgr_csrf = await login_as(client, "manager@workforce.demo")
    gaps = await client.get("/api/v1/reports/coverage-gaps")
    assert gaps.status_code == 200
    risk = await client.get("/api/v1/reports/work-at-risk")
    assert any(r["id"] == "task_5" for r in risk.json()["rows"])

    # Staffing scenario: proposing Aarav off on Dec 18 without reassigning task_2 keeps task_2 at risk; reassigning clears it
    scen1 = await client.post(
        "/api/v1/scenarios/staffing",
        json={"team_id": "team_eng", "employee_id": "emp_aarav", "proposed_leave_start": "2026-12-18", "proposed_leave_end": "2026-12-18"},
        headers={"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"},
    )
    assert scen1.status_code == 200
    assert scen1.json()["daily_coverage"][0]["gap"] == 1
    assert any(t["id"] == "task_2" for t in scen1.json()["remaining_at_risk_tasks"])

    scen2 = await client.post(
        "/api/v1/scenarios/staffing",
        json={
            "team_id": "team_eng",
            "employee_id": "emp_aarav",
            "proposed_leave_start": "2026-12-18",
            "proposed_leave_end": "2026-12-18",
            "reassigned_task_id": "task_2",
            "new_task_owner_id": "emp_diya",
        },
        headers={"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"},
    )
    assert scen2.json()["remaining_at_risk_tasks"] == []

    # Finance bonus pool scenario
    fin_csrf = await login_as(client, "finance.prep@workforce.demo")
    b_scen = await client.post(
        "/api/v1/scenarios/bonus-pool",
        json={"cycle_id": "cycle_2026_12", "proposed_budget_inr": "5000.00"},
        headers={"X-CSRF-Token": fin_csrf, "Origin": "http://testserver"},
    )
    assert b_scen.status_code == 200
    assert b_scen.json()["within_budget"] is False


@pytest.mark.anyio
async def test_ics_feed_revocation_digest_preview_and_cron_month_end_clamp(client, env):
    # Seeded calendar token works, then revoking blocks access
    feed = await client.get("/api/v1/calendar/feed.ics?token=demo-cal-token-aarav")
    assert feed.status_code == 200
    assert "BEGIN:VCALENDAR" in feed.text
    assert "HR only private note" not in feed.text

    emp_csrf = await login_as(client, "employee@workforce.demo")
    rev = await client.delete(
        "/api/v1/integrations/calendar-token/ct_aarav",
        headers={"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"},
    )
    assert rev.status_code == 200
    assert (await client.get("/api/v1/calendar/feed.ics?token=demo-cal-token-aarav")).status_code == 401

    # Digest preview & send in preview mode
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    sent = await client.post(
        "/api/v1/integrations/digests/send",
        json={},
        headers={"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"},
    )
    assert sent.status_code == 200
    assert all(r["status"] == "previewed" for r in sent.json()["results"])

    # Cron job on Friday 2026-12-11 IST generates weekly Friday template task idempotently
    r1 = await run_scheduled_jobs(env, dt.datetime(2026, 12, 11, 10, 0, tzinfo=dt.timezone.utc))
    r2 = await run_scheduled_jobs(env, dt.datetime(2026, 12, 11, 10, 15, tzinfo=dt.timezone.utc))
    assert r1["created_tasks"] == 1
    assert r2["created_tasks"] == 0  # idempotent!

    # Monthly day_of_month=28 runs on Feb 28 (2027-02-28)
    r_feb = await run_scheduled_jobs(env, dt.datetime(2027, 2, 28, 10, 0, tzinfo=dt.timezone.utc))
    assert r_feb["created_tasks"] == 1

    # Manual trigger endpoint + clearing owner_id on task / manager_id on employee
    admin_csrf = await login_as(client, "admin@workforce.demo")
    admin_headers = {"X-CSRF-Token": admin_csrf, "Origin": "http://testserver"}
    job_resp = await client.post("/api/v1/integrations/jobs/run", headers=admin_headers)
    assert job_resp.status_code == 200
    assert "ist_date" in job_resp.json()

    clear_owner = await client.patch(
        "/api/v1/work/tasks/task_1",
        json={"owner_id": None, "expected_version": 1},
        headers=admin_headers,
    )
    assert clear_owner.status_code == 200
    t1 = await client.get("/api/v1/work/tasks/task_1")
    assert t1.json()["owner_id"] is None

    clear_mgr = await client.patch(
        "/api/v1/people/employees/emp_rohan",
        json={"manager_id": None},
        headers=admin_headers,
    )
    assert clear_mgr.status_code == 200
    rohan = await client.get("/api/v1/people/employees/emp_rohan")
    assert rohan.json()["manager_id"] is None
