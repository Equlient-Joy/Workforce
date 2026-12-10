from __future__ import annotations

import json
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt, build_notification_stmt
from workforce_api.db import D1Client, new_id, now_ist_date, now_utc_iso
from workforce_api.security import Actor, get_current_actor, get_db

router = APIRouter(tags=["requests"])


class CorrectionCreate(BaseModel):
    attendance_day_id: str | None = None
    local_date: str | None = None
    requested_clock_in_utc: str
    requested_clock_out_utc: str
    requested_mode: str = "office"
    reason: str


class SwapCreate(BaseModel):
    proposer_shift_id: str
    target_shift_id: str


class DecisionRequest(BaseModel):
    action: str  # approve | reject
    comment: str = ""
    expected_version: int


def _can_decide(actor: Actor, req: dict) -> bool:
    if actor.employee_id == req["requester_employee_id"]:
        return False
    if "org_admin" in actor.roles:
        return True
    role = req["current_approver_role"]
    if role == "manager" and ("manager" in actor.roles or "hr" in actor.roles):
        return True
    if role and role in actor.roles:
        return True
    return False


@router.get("/api/v1/requests")
async def list_requests(
    kind: str | None = None,
    status: str | None = None,
    scope: str = "inbox",
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    where = ["r.org_id = ?"]
    params: list[object] = [actor.org_id]
    if kind:
        where.append("r.kind = ?")
        params.append(kind)
    if status:
        where.append("r.status = ?")
        params.append(status)

    if scope == "mine":
        where.append("r.requester_employee_id = ?")
        params.append(actor.employee_id)
    else:
        # Permission-scoped inbox visibility
        if not actor.roles.intersection({"hr", "org_admin"}):
            clauses = ["r.requester_employee_id = ?", "r.current_approver_employee_id = ?"]
            params.extend([actor.employee_id, actor.employee_id])
            for role in ("manager", "finance", "office_services"):
                if role in actor.roles:
                    clauses.append("r.current_approver_role = ?")
                    params.append(role)
            where.append(f"({' OR '.join(clauses)})")

    offset = (page - 1) * page_size
    rows = await db.fetch_all(
        f"""
        SELECT r.*, req_e.full_name AS requester_name, app_e.full_name AS approver_name
        FROM requests r
        JOIN employees req_e ON req_e.id = r.requester_employee_id
        LEFT JOIN employees app_e ON app_e.id = r.current_approver_employee_id
        WHERE {' AND '.join(where)}
        ORDER BY r.created_at DESC
        LIMIT ? OFFSET ?
        """,
        (*params, page_size, offset),
    )
    return {"items": rows, "page": page, "page_size": page_size}


@router.get("/api/v1/requests/{request_id}")
async def get_request_detail(request_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    req = await db.fetch_one(
        """
        SELECT r.*, req_e.full_name AS requester_name, app_e.full_name AS approver_name
        FROM requests r
        JOIN employees req_e ON req_e.id = r.requester_employee_id
        LEFT JOIN employees app_e ON app_e.id = r.current_approver_employee_id
        WHERE r.id = ? AND r.org_id = ?
        """,
        (request_id, actor.org_id),
    )
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")

    decisions = await db.fetch_all(
        """
        SELECT d.*, e.full_name AS actor_name
        FROM request_decisions d
        JOIN accounts a ON a.id = d.actor_account_id
        JOIN employees e ON e.id = a.employee_id
        WHERE d.request_id = ?
        ORDER BY d.created_at ASC
        """,
        (request_id,),
    )
    detail: dict = {}
    if req["kind"] == "leave":
        detail = await db.fetch_one("SELECT * FROM leave_requests WHERE request_id = ?", (request_id,)) or {}
        if "hr" not in actor.roles and req["requester_employee_id"] != actor.employee_id:
            detail["private_note"] = None
    elif req["kind"] == "attendance_correction":
        detail = await db.fetch_one("SELECT * FROM attendance_corrections WHERE request_id = ?", (request_id,)) or {}
    elif req["kind"] == "shift_swap":
        detail = await db.fetch_one("SELECT * FROM shift_swaps WHERE request_id = ?", (request_id,)) or {}
    elif req["kind"] == "bonus_proposal":
        detail = await db.fetch_one("SELECT * FROM bonus_proposals WHERE request_id = ?", (request_id,)) or {}
    elif req["kind"] == "expense":
        detail = await db.fetch_one("SELECT * FROM expenses WHERE request_id = ?", (request_id,)) or {}
    elif req["kind"] == "equipment_loan":
        detail = await db.fetch_one(
            "SELECT l.*, a.asset_tag, a.name AS asset_name FROM equipment_loans l JOIN assets a ON a.id = l.asset_id WHERE l.request_id = ?",
            (request_id,),
        ) or {}
    elif req["kind"] == "ticket":
        detail = await db.fetch_one("SELECT * FROM tickets WHERE request_id = ?", (request_id,)) or {}

    return {**req, "detail": detail, "decisions": decisions, "can_decide": _can_decide(actor, req)}


@router.post("/api/v1/attendance/corrections", status_code=201)
async def submit_attendance_correction(
    payload: CorrectionCreate,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    att_id = payload.attendance_day_id
    if not att_id:
        if not payload.local_date:
            raise HTTPException(status_code=422, detail="attendance_day_id or local_date is required")
        existing = await db.fetch_one(
            "SELECT id FROM attendance_days WHERE org_id = ? AND employee_id = ? AND local_date = ?",
            (actor.org_id, actor.employee_id, payload.local_date),
        )
        if existing:
            att_id = existing["id"]
        else:
            att_id = new_id("att")
            await db.execute(
                "INSERT INTO attendance_days (id, org_id, employee_id, local_date, clock_in_utc, clock_out_utc, work_mode, status, version) VALUES (?, ?, ?, ?, NULL, NULL, ?, 'missing', 1)",
                (att_id, actor.org_id, actor.employee_id, payload.local_date, payload.requested_mode),
            )

    att = await db.fetch_one("SELECT * FROM attendance_days WHERE id = ? AND org_id = ?", (att_id, actor.org_id))
    if not att or att["employee_id"] != actor.employee_id:
        raise HTTPException(status_code=404, detail="Attendance record not found")

    emp = await db.fetch_one("SELECT manager_id FROM employees WHERE id = ?", (actor.employee_id,))
    approver_emp_id = emp["manager_id"] if emp and emp["manager_id"] else None
    req_id = new_id("req")
    now_iso = now_utc_iso()
    stmts = [
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, created_at)
            VALUES (?, ?, 'attendance_correction', ?, ?, 'manager', ?, 'pending', 1, ?)
            """,
            (req_id, actor.org_id, f"Attendance correction ({att['local_date']})", actor.employee_id, approver_emp_id, now_iso),
        ),
        db.prepare(
            """
            INSERT INTO attendance_corrections (request_id, attendance_day_id, requested_clock_in_utc, requested_clock_out_utc, requested_mode, reason)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (req_id, att_id, payload.requested_clock_in_utc, payload.requested_clock_out_utc, payload.requested_mode, payload.reason),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="attendance_correction",
            object_id=req_id,
            action="submit",
            changed_fields=["attendance_day_id", "reason"],
        ),
    ]
    await db.batch(stmts)
    return {"request_id": req_id, "status": "pending", "version": 1}


@router.post("/api/v1/swaps", status_code=201)
async def propose_swap(payload: SwapCreate, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    sh_a = await db.fetch_one("SELECT * FROM shifts WHERE id = ? AND org_id = ?", (payload.proposer_shift_id, actor.org_id))
    sh_b = await db.fetch_one("SELECT * FROM shifts WHERE id = ? AND org_id = ?", (payload.target_shift_id, actor.org_id))
    if not sh_a or not sh_b:
        raise HTTPException(status_code=404, detail="Shift not found")
    if sh_a["employee_id"] != actor.employee_id:
        raise HTTPException(status_code=403, detail="You can only swap your own shift")
    if sh_b["employee_id"] == actor.employee_id:
        raise HTTPException(status_code=422, detail="Target shift must belong to a teammate")
    if sh_a["team_id"] != sh_b["team_id"]:
        raise HTTPException(status_code=422, detail="Both shifts must belong to the same team")
    today = now_ist_date()
    if sh_a["local_date"] <= today or sh_b["local_date"] <= today:
        raise HTTPException(status_code=422, detail="Both shifts must be future shifts")

    req_id = new_id("req")
    now_iso = now_utc_iso()
    target_acc = await db.fetch_one("SELECT id FROM accounts WHERE employee_id = ?", (sh_b["employee_id"],))
    stmts = [
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, created_at)
            VALUES (?, ?, 'shift_swap', ?, ?, 'employee', ?, 'pending', 1, ?)
            """,
            (req_id, actor.org_id, f"Shift swap ({sh_a['local_date']} <-> {sh_b['local_date']})", actor.employee_id, sh_b["employee_id"], now_iso),
        ),
        db.prepare(
            """
            INSERT INTO shift_swaps (request_id, proposer_shift_id, target_shift_id, proposer_shift_version, target_shift_version, teammate_accepted_at)
            VALUES (?, ?, ?, ?, ?, NULL)
            """,
            (req_id, sh_a["id"], sh_b["id"], sh_a["version"], sh_b["version"]),
        ),
    ]
    if target_acc:
        stmts.append(
            build_notification_stmt(
                db,
                org_id=actor.org_id,
                recipient_account_id=target_acc["id"],
                kind="swap_proposed",
                title=f"{actor.full_name} proposed a shift swap ({sh_a['local_date']} <-> {sh_b['local_date']})",
                link_path=f"/requests?id={req_id}",
            )
        )
    await db.batch(stmts)
    return {"request_id": req_id, "status": "pending", "version": 1}


@router.post("/api/v1/swaps/{request_id}/accept")
async def accept_swap(request_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    row = await db.fetch_one(
        """
        SELECT r.*, ss.target_shift_id, sh.employee_id AS target_employee_id, t.lead_employee_id
        FROM requests r
        JOIN shift_swaps ss ON ss.request_id = r.id
        JOIN shifts sh ON sh.id = ss.target_shift_id
        JOIN teams t ON t.id = sh.team_id
        WHERE r.id = ? AND r.org_id = ?
        """,
        (request_id, actor.org_id),
    )
    if not row:
        raise HTTPException(status_code=404, detail="Swap request not found")
    if row["target_employee_id"] != actor.employee_id:
        raise HTTPException(status_code=403, detail="Only the target teammate can accept this swap")

    now_iso = now_utc_iso()
    res = await db.batch([
        db.prepare(
            """
            UPDATE requests
            SET status = 'awaiting_manager', current_approver_role = 'manager', current_approver_employee_id = ?, version = version + 1
            WHERE id = ? AND status = 'pending' AND version = ?
            """,
            (row["lead_employee_id"], request_id, row["version"]),
        ),
        db.prepare(
            """
            UPDATE shift_swaps SET teammate_accepted_at = ?
            WHERE request_id = ? AND EXISTS (SELECT 1 FROM requests WHERE id = ? AND status = 'awaiting_manager' AND version = ?)
            """,
            (now_iso, request_id, request_id, int(row["version"]) + 1),
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Swap state changed concurrently")
    return {"request_id": request_id, "status": "awaiting_manager", "version": int(row["version"]) + 1}


@router.post("/api/v1/requests/{request_id}/decide")
async def decide_request(
    request_id: str,
    payload: DecisionRequest,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    if payload.action not in {"approve", "reject"}:
        raise HTTPException(status_code=422, detail="action must be approve or reject")

    req = await db.fetch_one("SELECT * FROM requests WHERE id = ? AND org_id = ?", (request_id, actor.org_id))
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if actor.employee_id == req["requester_employee_id"]:
        raise HTTPException(status_code=403, detail="Cannot decide your own request")
    if not _can_decide(actor, req):
        raise HTTPException(status_code=403, detail="Not authorized to decide this request")
    if req["version"] != payload.expected_version or req["status"] not in {"pending", "awaiting_manager"}:
        raise HTTPException(status_code=409, detail="Request already decided or version is stale")

    new_status = "approved" if payload.action == "approve" else "rejected"
    now_iso = now_utc_iso()
    decision_id = new_id("rdec")
    new_ver = payload.expected_version + 1
    req_acc = await db.fetch_one("SELECT id FROM accounts WHERE employee_id = ?", (req["requester_employee_id"],))

    stmts = []

    if payload.action == "reject" or req["kind"] in {"ticket", "expense"}:
        # Simple guarded claim (no extra precondition inside claim)
        stmts.append(
            db.prepare(
                """
                UPDATE requests SET status = ?, version = version + 1, decided_at = ?
                WHERE id = ? AND org_id = ? AND version = ? AND status IN ('pending', 'awaiting_manager')
                """,
                (new_status, now_iso, request_id, actor.org_id, payload.expected_version),
            )
        )
    elif req["kind"] == "leave":
        lr = await db.fetch_one("SELECT * FROM leave_requests WHERE request_id = ?", (request_id,))
        year = int(lr["start_date"][:4])
        stmts.append(
            db.prepare(
                """
                UPDATE requests SET status = 'approved', version = version + 1, decided_at = ?
                WHERE id = ? AND org_id = ? AND version = ? AND status = 'pending'
                  AND EXISTS (
                    SELECT 1 FROM leave_entitlements
                    WHERE org_id = ? AND employee_id = ? AND year = ? AND leave_type = ?
                      AND (allocated_days - used_days) >= ?
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM leave_requests olr
                    JOIN requests orq ON orq.id = olr.request_id
                    WHERE olr.employee_id = ? AND orq.status = 'approved' AND olr.request_id != ?
                      AND olr.start_date <= ? AND olr.end_date >= ?
                  )
                """,
                (
                    now_iso,
                    request_id,
                    actor.org_id,
                    payload.expected_version,
                    actor.org_id,
                    lr["employee_id"],
                    year,
                    lr["leave_type"],
                    lr["days_charged"],
                    lr["employee_id"],
                    request_id,
                    lr["end_date"],
                    lr["start_date"],
                ),
            )
        )
        stmts.append(
            db.prepare(
                """
                UPDATE leave_entitlements SET used_days = used_days + ?
                WHERE org_id = ? AND employee_id = ? AND year = ? AND leave_type = ?
                  AND EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = 'approved')
                """,
                (lr["days_charged"], actor.org_id, lr["employee_id"], year, lr["leave_type"], request_id, new_ver, now_iso),
            )
        )
    elif req["kind"] == "attendance_correction":
        ac = await db.fetch_one("SELECT * FROM attendance_corrections WHERE request_id = ?", (request_id,))
        stmts.append(
            db.prepare(
                "UPDATE requests SET status = 'approved', version = version + 1, decided_at = ? WHERE id = ? AND org_id = ? AND version = ? AND status = 'pending'",
                (now_iso, request_id, actor.org_id, payload.expected_version),
            )
        )
        stmts.append(
            db.prepare(
                """
                UPDATE attendance_days
                SET clock_in_utc = ?, clock_out_utc = ?, work_mode = ?, status = 'corrected', version = version + 1
                WHERE id = ? AND EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = 'approved')
                """,
                (ac["requested_clock_in_utc"], ac["requested_clock_out_utc"], ac["requested_mode"], ac["attendance_day_id"], request_id, new_ver, now_iso),
            )
        )
    elif req["kind"] == "shift_swap":
        ss = await db.fetch_one("SELECT * FROM shift_swaps WHERE request_id = ?", (request_id,))
        if not ss or not ss["teammate_accepted_at"]:
            raise HTTPException(status_code=409, detail="Teammate must accept the swap before manager approval")
        sh_a = await db.fetch_one("SELECT * FROM shifts WHERE id = ?", (ss["proposer_shift_id"],))
        sh_b = await db.fetch_one("SELECT * FROM shifts WHERE id = ?", (ss["target_shift_id"],))
        if not sh_a or not sh_b:
            raise HTTPException(status_code=409, detail="One of the shifts no longer exists")
        # Recheck shift versions + no approved leave on swapped dates in Statement 1's WHERE
        stmts.append(
            db.prepare(
                """
                UPDATE requests SET status = 'approved', version = version + 1, decided_at = ?
                WHERE id = ? AND org_id = ? AND version = ? AND status = 'awaiting_manager'
                  AND EXISTS (SELECT 1 FROM shifts WHERE id = ? AND version = ?)
                  AND EXISTS (SELECT 1 FROM shifts WHERE id = ? AND version = ?)
                  AND NOT EXISTS (
                    SELECT 1 FROM leave_requests lr JOIN requests r2 ON r2.id = lr.request_id
                    WHERE r2.status = 'approved'
                      AND ((lr.employee_id = ? AND ? BETWEEN lr.start_date AND lr.end_date)
                        OR (lr.employee_id = ? AND ? BETWEEN lr.start_date AND lr.end_date))
                  )
                  AND (? = ? OR NOT EXISTS (SELECT 1 FROM shifts s1 WHERE s1.org_id = ? AND s1.employee_id = ? AND s1.local_date = ?))
                  AND (? = ? OR NOT EXISTS (SELECT 1 FROM shifts s2 WHERE s2.org_id = ? AND s2.employee_id = ? AND s2.local_date = ?))
                """,
                (
                    now_iso,
                    request_id,
                    actor.org_id,
                    payload.expected_version,
                    sh_a["id"],
                    ss["proposer_shift_version"],
                    sh_b["id"],
                    ss["target_shift_version"],
                    sh_a["employee_id"],
                    sh_b["local_date"],
                    sh_b["employee_id"],
                    sh_a["local_date"],
                    sh_a["local_date"],
                    sh_b["local_date"],
                    actor.org_id,
                    sh_a["employee_id"],
                    sh_b["local_date"],
                    sh_a["local_date"],
                    sh_b["local_date"],
                    actor.org_id,
                    sh_b["employee_id"],
                    sh_a["local_date"],
                ),
            )
        )
        # Swap (local_date, start_time, end_time, work_mode) via temp local_date to respect UNIQUE(org_id, employee_id, local_date) & FKs
        tmp_date = f"__swap_{sh_a['id']}"
        gate = "EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = 'approved')"
        stmts.extend([
            db.prepare(f"UPDATE shifts SET local_date = ? WHERE id = ? AND {gate}", (tmp_date, sh_a["id"], request_id, new_ver, now_iso)),
            db.prepare(
                f"UPDATE shifts SET local_date = ?, start_time = ?, end_time = ?, work_mode = ?, version = version + 1 WHERE id = ? AND {gate}",
                (sh_a["local_date"], sh_a["start_time"], sh_a["end_time"], sh_a["work_mode"], sh_b["id"], request_id, new_ver, now_iso),
            ),
            db.prepare(
                f"UPDATE shifts SET local_date = ?, start_time = ?, end_time = ?, work_mode = ?, version = version + 1 WHERE id = ? AND {gate}",
                (sh_b["local_date"], sh_b["start_time"], sh_b["end_time"], sh_b["work_mode"], sh_a["id"], request_id, new_ver, now_iso),
            ),
        ])
    elif req["kind"] == "bonus_proposal":
        bp = await db.fetch_one(
            """
            SELECT bp.*, pr.status AS review_status, bc.budget_paise, bc.period_month
            FROM bonus_proposals bp
            JOIN performance_reviews pr ON pr.id = bp.review_id
            JOIN bonus_cycles bc ON bc.id = bp.cycle_id
            WHERE bp.request_id = ?
            """,
            (request_id,),
        )
        if not bp or bp["review_status"] != "published" or bp["proposed_paise"] is None:
            raise HTTPException(status_code=409, detail="Review must be published before approving bonus proposal")
        stmts.append(
            db.prepare(
                """
                UPDATE requests SET status = 'approved', version = version + 1, decided_at = ?
                WHERE id = ? AND org_id = ? AND version = ? AND status = 'pending'
                  AND (
                    COALESCE((
                      SELECT SUM(bp2.proposed_paise)
                      FROM bonus_proposals bp2
                      JOIN requests r2 ON r2.id = bp2.request_id
                      WHERE bp2.cycle_id = ? AND r2.status = 'approved'
                    ), 0) + ? <= (SELECT budget_paise FROM bonus_cycles WHERE id = ?)
                  )
                """,
                (now_iso, request_id, actor.org_id, payload.expected_version, bp["cycle_id"], bp["proposed_paise"], bp["cycle_id"]),
            )
        )
        # Add/update bonus line in open draft pay run for that period_month
        draft_st = await db.fetch_one(
            """
            SELECT ps.id AS statement_id, pr.id AS run_id
            FROM pay_statements ps
            JOIN pay_runs pr ON pr.id = ps.pay_run_id
            WHERE pr.org_id = ? AND pr.period_month = ? AND pr.status != 'finalized' AND ps.employee_id = ?
            """,
            (actor.org_id, bp["period_month"], bp["employee_id"]),
        )
        if draft_st:
            adj_id = new_id("adj")
            bonus_gate = (
                "EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = 'approved')"
                " AND EXISTS (SELECT 1 FROM pay_runs WHERE id = ? AND status != 'finalized')"
            )
            stmts.append(
                db.prepare(
                    f"""
                    INSERT INTO pay_adjustment_lines (id, statement_id, kind, description, amount_paise, source_ref_type, source_ref_id, resolved)
                    SELECT ?, ?, 'bonus', 'Approved cycle performance bonus', ?, 'bonus_proposal', ?, 1
                    WHERE {bonus_gate}
                    """,
                    (adj_id, draft_st["statement_id"], bp["proposed_paise"], request_id, request_id, new_ver, now_iso, draft_st["run_id"]),
                )
            )
            stmts.append(
                db.prepare(
                    f"""
                    UPDATE pay_statements
                    SET bonus_paise = bonus_paise + ?, net_paise = net_paise + ?
                    WHERE id = ? AND {bonus_gate}
                    """,
                    (bp["proposed_paise"], bp["proposed_paise"], draft_st["statement_id"], request_id, new_ver, now_iso, draft_st["run_id"]),
                )
            )
            stmts.append(
                db.prepare(
                    "UPDATE pay_runs SET version = version + 1 WHERE id = ? AND status != 'finalized' AND EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = 'approved')",
                    (draft_st["run_id"], request_id, new_ver, now_iso),
                )
            )
    elif req["kind"] == "equipment_loan":
        loan = await db.fetch_one("SELECT * FROM equipment_loans WHERE request_id = ?", (request_id,))
        stmts.append(
            db.prepare(
                """
                UPDATE requests SET status = 'approved', version = version + 1, decided_at = ?
                WHERE id = ? AND org_id = ? AND version = ? AND status = 'pending'
                  AND EXISTS (SELECT 1 FROM assets WHERE id = ? AND status = 'available')
                  AND NOT EXISTS (SELECT 1 FROM equipment_loans WHERE asset_id = ? AND status IN ('approved', 'issued'))
                """,
                (now_iso, request_id, actor.org_id, payload.expected_version, loan["asset_id"], loan["asset_id"]),
            )
        )
        stmts.append(
            db.prepare(
                """
                UPDATE equipment_loans SET status = 'approved'
                WHERE request_id = ? AND EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = 'approved')
                """,
                (request_id, request_id, new_ver, now_iso),
            )
        )

    # Gate decision history, audit, and notification on Claim success
    gate_sql = "EXISTS (SELECT 1 FROM requests WHERE id = ? AND version = ? AND decided_at = ? AND status = ?)"
    stmts.append(
        db.prepare(
            f"INSERT INTO request_decisions (id, request_id, actor_account_id, action, comment, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE {gate_sql}",
            (decision_id, request_id, actor.account_id, new_status, payload.comment, now_iso, request_id, new_ver, now_iso, new_status),
        )
    )
    stmts.append(
        db.prepare(
            f"INSERT INTO audit_events (id, org_id, actor_account_id, object_type, object_id, action, changed_fields_json, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE {gate_sql}",
            (new_id("aud"), actor.org_id, actor.account_id, req["kind"], request_id, new_status, json.dumps(["status"]), now_iso, request_id, new_ver, now_iso, new_status),
        )
    )
    if req_acc:
        stmts.append(
            db.prepare(
                f"INSERT INTO notifications (id, org_id, recipient_account_id, kind, title, link_path, read_at, created_at) SELECT ?, ?, ?, 'decision', ?, ?, NULL, ? WHERE {gate_sql}",
                (new_id("ntf"), actor.org_id, req_acc["id"], f"{actor.full_name} {new_status}: {req['subject']}", f"/requests?id={request_id}", now_iso, request_id, new_ver, now_iso, new_status),
            )
        )

    res = await db.batch(stmts)
    if res[0]["changes"] == 0:
        raise HTTPException(
            status_code=409,
            detail="Decision conflict: stale state, changed shift, insufficient balance/budget, or asset unavailable",
        )
    return {"request_id": request_id, "status": new_status, "version": new_ver, "decision_id": decision_id}


@router.get("/api/v1/notifications")
async def list_notifications(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        "SELECT * FROM notifications WHERE recipient_account_id = ? ORDER BY created_at DESC LIMIT 50",
        (actor.account_id,),
    )
    unread = sum(1 for r in rows if r["read_at"] is None)
    return {"items": rows, "unread_count": unread}


@router.post("/api/v1/notifications/{notification_id}/read")
async def mark_notification_read(
    notification_id: str,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    await db.execute(
        "UPDATE notifications SET read_at = ? WHERE id = ? AND recipient_account_id = ? AND read_at IS NULL",
        (now_utc_iso(), notification_id, actor.account_id),
    )
    return {"id": notification_id, "read": True}
