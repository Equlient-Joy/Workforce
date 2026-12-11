from __future__ import annotations

import pytest
from workforce_api.db import D1Client
from tests.conftest import login_as


@pytest.mark.anyio
async def test_payroll_exceptions_two_person_finalization_and_employee_view(client):
    # Employee cannot access pay runs list
    await login_as(client, "employee@workforce.demo")
    assert (await client.get("/api/v1/payroll/runs")).status_code == 403

    # Employee CAN view own finalized 2026-11 statement, NOT draft 2026-12
    mine = await client.get("/api/v1/payroll/my-statements")
    assert mine.status_code == 200
    assert len(mine.json()["items"]) == 1
    assert mine.json()["items"][0]["period_month"] == "2026-11"
    assert (await client.get("/api/v1/payroll/statements/st_12_aarav")).status_code == 403

    # Finance preparer cannot finalize own run, nor finalize while unresolved items exist
    prep_csrf = await login_as(client, "finance.prep@workforce.demo")
    prep_headers = {"X-CSRF-Token": prep_csrf, "Origin": "http://testserver"}
    run_detail = await client.get("/api/v1/payroll/runs/run_2026_12")
    assert run_detail.json()["unresolved_count"] == 2  # 1 unpaid_leave line + 1 pending attendance correction

    # Resolve unpaid_leave line, approve pending attendance correction
    res_adj = await client.post("/api/v1/payroll/adjustments/adj_12_kabir_unp/resolve", headers=prep_headers)
    assert res_adj.status_code == 200

    # Preparer blocked from finalizing own run (403)
    self_fin = await client.post("/api/v1/payroll/runs/run_2026_12/finalize", headers=prep_headers)
    assert self_fin.status_code == 403

    # Reviewer blocked while pending attendance correction still open (409)
    rev_csrf = await login_as(client, "finance.rev@workforce.demo")
    rev_headers = {"X-CSRF-Token": rev_csrf, "Origin": "http://testserver"}
    blocked_fin = await client.post("/api/v1/payroll/runs/run_2026_12/finalize", headers=rev_headers)
    assert blocked_fin.status_code == 409

    # Manager approves attendance correction -> Reviewer can now finalize
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    await client.post(
        "/api/v1/requests/req_att_1/decide",
        json={"action": "approve", "expected_version": 1},
        headers={"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"},
    )

    rev_csrf = await login_as(client, "finance.rev@workforce.demo")
    rev_headers = {"X-CSRF-Token": rev_csrf, "Origin": "http://testserver"}
    ok_fin = await client.post("/api/v1/payroll/runs/run_2026_12/finalize", headers=rev_headers)
    assert ok_fin.status_code == 200
    assert ok_fin.json()["finalized_by"] == "Neha Kapoor"

    # Adjustment on finalized run rejected 409
    post_adj = await client.post(
        "/api/v1/payroll/statements/st_12_aarav/adjustments",
        json={"kind": "addition", "description": "Late bonus", "amount_inr": "1000.00"},
        headers=rev_headers,
    )
    assert post_adj.status_code == 409

    # CSV export works for finance
    csv_resp = await client.get("/api/v1/payroll/runs/run_2026_12/export.csv")
    assert csv_resp.status_code == 200
    assert "Aarav Sharma" in csv_resp.text


@pytest.mark.anyio
async def test_review_publish_bonus_override_and_budget_limit(client, env):
    # Manager submits Aarav's review with evidence
    mgr_csrf = await login_as(client, "manager@workforce.demo")
    mgr_headers = {"X-CSRF-Token": mgr_csrf, "Origin": "http://testserver"}
    sub = await client.post(
        "/api/v1/reviews",
        json={
            "cycle_id": "cycle_2026_12",
            "employee_id": "emp_aarav",
            "goals": ["Ship D1 atomic batching"],
            "outcomes_text": "Shipped ahead of schedule.",
            "manager_feedback": "Exceeds expectations.",
            "evidence_task_ids": ["task_3"],
            "rating": "exceeds",
        },
        headers=mgr_headers,
    )
    assert sub.status_code == 201

    # HR publishes -> computes 15000000 * 5% * 1.25 = 937500 paise (INR 9,375.00)
    hr_csrf = await login_as(client, "hr@workforce.demo")
    pub = await client.post(
        "/api/v1/reviews/rev_aarav/publish",
        headers={"X-CSRF-Token": hr_csrf, "Origin": "http://testserver"},
    )
    assert pub.status_code == 200
    assert pub.json()["computed_paise"] == 937_500
    bonus_req_id = pub.json()["bonus_request_id"]

    # Finance override without reason -> 422
    fin_csrf = await login_as(client, "finance.prep@workforce.demo")
    fin_headers = {"X-CSRF-Token": fin_csrf, "Origin": "http://testserver"}
    bad_ovr = await client.patch(
        f"/api/v1/bonuses/proposals/{bonus_req_id}",
        json={"proposed_inr": "30000.00", "override_reason": "   "},
        headers=fin_headers,
    )
    assert bad_ovr.status_code == 422

    # Override above remaining cycle budget (budget = 25000.00 INR) -> approval returns 409
    await client.patch(
        f"/api/v1/bonuses/proposals/{bonus_req_id}",
        json={"proposed_inr": "30000.00", "override_reason": "Exceptional launch"},
        headers=fin_headers,
    )
    over_budget = await client.post(
        f"/api/v1/requests/{bonus_req_id}/decide",
        json={"action": "approve", "expected_version": 1},
        headers=fin_headers,
    )
    assert over_budget.status_code == 409

    # Valid override within budget approves and updates draft 2026-12 statement
    await client.patch(
        f"/api/v1/bonuses/proposals/{bonus_req_id}",
        json={"proposed_inr": "10000.00", "override_reason": "Aligned with pool"},
        headers=fin_headers,
    )
    ok = await client.post(
        f"/api/v1/requests/{bonus_req_id}/decide",
        json={"action": "approve", "expected_version": 1},
        headers=fin_headers,
    )
    assert ok.status_code == 200

    db = D1Client(env.DB)
    st = await db.fetch_one("SELECT bonus_paise, net_paise FROM pay_statements WHERE id = 'st_12_aarav'")
    assert st["bonus_paise"] == 1_000_000
    assert st["net_paise"] == 16_000_000


@pytest.mark.anyio
async def test_adjustment_bumps_run_version_and_finalize_audit_is_conditional(client, env):
    db = D1Client(env.DB)
    before_run = await db.fetch_one("SELECT version FROM pay_runs WHERE id = 'run_2026_12'")
    assert before_run["version"] == 1

    prep_csrf = await login_as(client, "finance.prep@workforce.demo")
    prep_headers = {"X-CSRF-Token": prep_csrf, "Origin": "http://testserver"}
    adj = await client.post(
        "/api/v1/payroll/statements/st_12_aarav/adjustments",
        json={"kind": "addition", "description": "Travel stipend", "amount_inr": "500.00", "resolved": False},
        headers=prep_headers,
    )
    assert adj.status_code == 201
    after_run = await db.fetch_one("SELECT version FROM pay_runs WHERE id = 'run_2026_12'")
    assert after_run["version"] == 2

    # Unblocking pre-checks then simulating concurrent version bump inside batch leaves zero finalize audit rows
    await db.execute("UPDATE pay_adjustment_lines SET resolved = 1 WHERE statement_id IN (SELECT id FROM pay_statements WHERE pay_run_id = 'run_2026_12')")
    await db.execute("UPDATE requests SET status = 'approved' WHERE id = 'req_att_1'")

    orig_batch = db.batch

    # Simulate another transaction bumping pay_runs.version right before finalize batch executes
    rev_csrf = await login_as(client, "finance.rev@workforce.demo")
    rev_headers = {"X-CSRF-Token": rev_csrf, "Origin": "http://testserver"}
    orig_client_batch = D1Client.batch

    async def racing_batch(self, stmts):
        if any("SET status = 'finalized'" in getattr(s, "_sql", "") for s in stmts):
            await orig_client_batch(
                self,
                [self.prepare("UPDATE pay_runs SET version = version + 1 WHERE id = 'run_2026_12'")],
            )
        return await orig_client_batch(self, stmts)

    D1Client.batch = racing_batch
    try:
        conflict = await client.post("/api/v1/payroll/runs/run_2026_12/finalize", headers=rev_headers)
        assert conflict.status_code == 409
    finally:
        D1Client.batch = orig_client_batch

    aud = await db.fetch_all("SELECT * FROM audit_events WHERE object_type = 'pay_run' AND object_id = 'run_2026_12' AND action = 'finalize'")
    assert aud == []
    st_row = await db.fetch_one("SELECT approver_name FROM pay_statements WHERE id = 'st_12_aarav'")
    assert st_row["approver_name"] is None
    _ = before_run, orig_batch


@pytest.mark.anyio
async def test_salary_records_rbac_and_upsert(client):
    await login_as(client, "hr@workforce.demo")
    assert (await client.get("/api/v1/payroll/salaries")).status_code == 403

    fin_csrf = await login_as(client, "finance.prep@workforce.demo")
    fin_headers = {"X-CSRF-Token": fin_csrf, "Origin": "http://testserver"}
    listed = await client.get("/api/v1/payroll/salaries")
    assert listed.status_code == 200
    assert any(r["employee_id"] == "emp_aarav" for r in listed.json()["items"])

    up = await client.post(
        "/api/v1/payroll/salaries",
        json={"employee_id": "emp_aarav", "effective_from": "2027-01-01", "monthly_base_inr": "165000.00"},
        headers=fin_headers,
    )
    assert up.status_code == 201
    assert up.json()["monthly_base_paise"] == 16_500_000
