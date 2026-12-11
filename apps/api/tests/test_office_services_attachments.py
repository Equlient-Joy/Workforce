from __future__ import annotations

import pytest
from tests.conftest import login_as


@pytest.mark.anyio
async def test_private_attachments_expenses_and_concurrent_loans(client):
    emp_csrf = await login_as(client, "employee@workforce.demo")
    emp_headers = {"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"}

    # Upload PNG receipt
    up = await client.post(
        "/api/v1/attachments",
        files={"file": ("taxi.png", b"\x89PNG\r\n\x1a\n1234", "image/png")},
        data={"owner_type": "expense", "owner_id": "pending"},
        headers=emp_headers,
    )
    assert up.status_code == 201
    att_id = up.json()["id"]

    # Invalid MIME rejected 415
    bad_mime = await client.post(
        "/api/v1/attachments",
        files={"file": ("script.sh", b"#!/bin/sh", "text/x-shellscript")},
        headers=emp_headers,
    )
    assert bad_mime.status_code == 415

    # Submit expense with receipt
    exp = await client.post(
        "/api/v1/expenses",
        json={"amount_inr": "850.00", "category": "Travel", "expense_date": "2026-12-10", "receipt_attachment_id": att_id},
        headers=emp_headers,
    )
    assert exp.status_code == 201
    exp_id = exp.json()["request_id"]

    # Another regular employee cannot download Aarav's private receipt (403)
    await login_as(client, "teammate@workforce.demo")
    assert (await client.get(f"/api/v1/attachments/{att_id}")).status_code == 403

    # Finance CAN download, approve, and reimburse
    fin_csrf = await login_as(client, "finance.prep@workforce.demo")
    fin_headers = {"X-CSRF-Token": fin_csrf, "Origin": "http://testserver"}
    dl = await client.get(f"/api/v1/attachments/{att_id}")
    assert dl.status_code == 200
    assert dl.content.startswith(b"\x89PNG")

    await client.post(f"/api/v1/requests/{exp_id}/decide", json={"action": "approve", "expected_version": 1}, headers=fin_headers)
    reimb = await client.post(f"/api/v1/expenses/{exp_id}/reimburse", json={"reimbursement_ref": "UTR-99210"}, headers=fin_headers)
    assert reimb.status_code == 200

    # Concurrent equipment loan: Aarav and Diya both request asset_monitor_02; only one approval succeeds
    emp_csrf = await login_as(client, "employee@workforce.demo")
    l1 = await client.post("/api/v1/loans", json={"asset_id": "asset_monitor_02", "due_date": "2026-12-30"}, headers={"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"})
    diya_csrf = await login_as(client, "teammate@workforce.demo")
    l2 = await client.post("/api/v1/loans", json={"asset_id": "asset_monitor_02", "due_date": "2026-12-30"}, headers={"X-CSRF-Token": diya_csrf, "Origin": "http://testserver"})
    assert l1.status_code == 201 and l2.status_code == 201

    off_csrf = await login_as(client, "office@workforce.demo")
    off_headers = {"X-CSRF-Token": off_csrf, "Origin": "http://testserver"}
    a1 = await client.post(f"/api/v1/requests/{l1.json()['request_id']}/decide", json={"action": "approve", "expected_version": 1}, headers=off_headers)
    a2 = await client.post(f"/api/v1/requests/{l2.json()['request_id']}/decide", json={"action": "approve", "expected_version": 1}, headers=off_headers)
    assert a1.status_code == 200
    assert a2.status_code == 409

    # Issue then return restores asset availability
    assert (await client.post(f"/api/v1/loans/{l1.json()['request_id']}/issue", headers=off_headers)).status_code == 200
    assert (await client.post(f"/api/v1/loans/{l1.json()['request_id']}/return", headers=off_headers)).status_code == 200


@pytest.mark.anyio
async def test_offboarding_shows_active_loans_and_policy_ack(client):
    await login_as(client, "hr@workforce.demo")
    inst = await client.get("/api/v1/lifecycle/instances")
    assert inst.status_code == 200
    off = next(i for i in inst.json()["items"] if i["employee_id"] == "emp_vikram")
    assert len(off["active_equipment_loans"]) == 1
    assert off["active_equipment_loans"][0]["asset_tag"] == "ASSET-LAP-03"

    # Policy acknowledgement
    emp_csrf = await login_as(client, "employee@workforce.demo")
    ack = await client.post(
        "/api/v1/policies/versions/pv_2/acknowledge",
        headers={"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"},
    )
    assert ack.status_code == 200
    await login_as(client, "hr@workforce.demo")
    mat = await client.get("/api/v1/policies/versions/pv_2/acknowledgements")
    aarav_row = next(r for r in mat.json()["items"] if r["employee_id"] == "emp_aarav")
    assert aarav_row["acknowledged_at"] is not None


@pytest.mark.anyio
async def test_kv_fallback_attachment_upload_and_download(client, env):
    env.FILES = None
    emp_csrf = await login_as(client, "employee@workforce.demo")
    emp_headers = {"X-CSRF-Token": emp_csrf, "Origin": "http://testserver"}

    # Seeded KV fixture downloads cleanly without R2
    seeded = await client.get("/api/v1/attachments/att_policy_v2")
    assert seeded.status_code == 200
    assert seeded.content.startswith(b"%PDF-1.4")

    # Upload & download new PDF via KV
    up = await client.post(
        "/api/v1/attachments",
        files={"file": ("receipt.pdf", b"%PDF-1.4\ntest", "application/pdf")},
        data={"owner_type": "expense", "owner_id": "pending"},
        headers=emp_headers,
    )
    assert up.status_code == 201
    att_id = up.json()["id"]
    dl = await client.get(f"/api/v1/attachments/{att_id}")
    assert dl.status_code == 200
    assert dl.content == b"%PDF-1.4\ntest"
