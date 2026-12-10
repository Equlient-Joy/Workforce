from __future__ import annotations

import datetime as dt
import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt, build_notification_stmt
from workforce_api.db import D1Client, iter_workdays, new_id, now_ist_date, now_utc_iso
from workforce_api.security import Actor, get_current_actor, get_db, require_roles

router = APIRouter(tags=["attendance_leave"])


class ClockInRequest(BaseModel):
    work_mode: str = "office"


class LeaveCreateRequest(BaseModel):
    leave_type: str
    start_date: str
    end_date: str
    private_note: str = ""
    idempotency_key: str | None = None


async def _calendar_context(db: D1Client, org_id: str) -> tuple[set[int], set[str]]:
    cal = await db.fetch_one("SELECT working_days_json FROM work_calendars WHERE org_id = ? LIMIT 1", (org_id,))
    working_days = set(json.loads(cal["working_days_json"])) if cal else {1, 2, 3, 4, 5}
    hol_rows = await db.fetch_all("SELECT local_date FROM holidays WHERE org_id = ?", (org_id,))
    holidays = {r["local_date"] for r in hol_rows}
    return working_days, holidays


@router.get("/api/v1/attendance/days")
async def list_attendance(
    employee_id: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    target_emp = employee_id or actor.employee_id
    if target_emp != actor.employee_id and not actor.roles.intersection({"manager", "hr", "finance", "org_admin"}):
        raise HTTPException(status_code=403, detail="Cannot view another employee's attendance")

    today = now_ist_date()
    d_from = date_from or f"{today[:7]}-01"
    d_to = date_to or today

    rows = await db.fetch_all(
        """
        SELECT a.*, e.full_name AS employee_name
        FROM attendance_days a
        JOIN employees e ON e.id = a.employee_id
        WHERE a.org_id = ? AND a.employee_id = ? AND a.local_date BETWEEN ? AND ?
        ORDER BY a.local_date DESC
        """,
        (actor.org_id, target_emp, d_from, d_to),
    )
    by_date = {r["local_date"]: r for r in rows}

    # Determine elapsed workdays without complete attendance, suppressed by approved leave or holiday
    working_days, holidays = await _calendar_context(db, actor.org_id)
    approved_leaves = await db.fetch_all(
        """
        SELECT lr.start_date, lr.end_date
        FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        WHERE r.org_id = ? AND lr.employee_id = ? AND r.status = 'approved'
          AND lr.end_date >= ? AND lr.start_date <= ?
        """,
        (actor.org_id, target_emp, d_from, d_to),
    )
    leave_dates: set[str] = set()
    for lv in approved_leaves:
        cur = dt.date.fromisoformat(lv["start_date"])
        end = dt.date.fromisoformat(lv["end_date"])
        while cur <= end:
            leave_dates.add(cur.isoformat())
            cur += dt.timedelta(days=1)

    yesterday = (dt.date.fromisoformat(today) - dt.timedelta(days=1)).isoformat()
    elapsed_end = min(d_to, yesterday)
    missing_dates: list[str] = []
    if d_from <= elapsed_end:
        for day in iter_workdays(d_from, elapsed_end, working_weekdays=working_days, holidays=holidays):
            if day in leave_dates:
                continue
            rec = by_date.get(day)
            if not rec or rec["status"] == "missing" or not rec["clock_out_utc"]:
                missing_dates.append(day)

    return {"items": rows, "missing_dates": missing_dates, "today_ist": today}


@router.post("/api/v1/attendance/clock-in", status_code=201)
async def clock_in(payload: ClockInRequest, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    today = now_ist_date()
    now_iso = now_utc_iso()
    existing = await db.fetch_one(
        "SELECT * FROM attendance_days WHERE org_id = ? AND employee_id = ? AND local_date = ?",
        (actor.org_id, actor.employee_id, today),
    )
    if existing:
        return {"id": existing["id"], "local_date": today, "status": existing["status"], "clock_in_utc": existing["clock_in_utc"], "already_clocked_in": True}

    att_id = new_id("att")
    await db.batch([
        db.prepare(
            """
            INSERT INTO attendance_days (id, org_id, employee_id, local_date, clock_in_utc, clock_out_utc, work_mode, status, version)
            VALUES (?, ?, ?, ?, ?, NULL, ?, 'open', 1)
            """,
            (att_id, actor.org_id, actor.employee_id, today, now_iso, payload.work_mode),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="attendance_day",
            object_id=att_id,
            action="clock_in",
            changed_fields=["clock_in_utc", "work_mode"],
        ),
    ])
    return {"id": att_id, "local_date": today, "status": "open", "clock_in_utc": now_iso}


@router.post("/api/v1/attendance/clock-out")
async def clock_out(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    today = now_ist_date()
    now_iso = now_utc_iso()
    existing = await db.fetch_one(
        "SELECT * FROM attendance_days WHERE org_id = ? AND employee_id = ? AND local_date = ?",
        (actor.org_id, actor.employee_id, today),
    )
    if not existing or not existing["clock_in_utc"]:
        raise HTTPException(status_code=409, detail="No active clock-in found for today")
    if existing["clock_out_utc"]:
        return {"id": existing["id"], "local_date": today, "status": existing["status"], "clock_out_utc": existing["clock_out_utc"]}

    await db.batch([
        db.prepare(
            "UPDATE attendance_days SET clock_out_utc = ?, status = 'complete', version = version + 1 WHERE id = ? AND clock_out_utc IS NULL",
            (now_iso, existing["id"]),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="attendance_day",
            object_id=existing["id"],
            action="clock_out",
            changed_fields=["clock_out_utc", "status"],
        ),
    ])
    return {"id": existing["id"], "local_date": today, "status": "complete", "clock_out_utc": now_iso}


@router.get("/api/v1/leave/balances")
async def leave_balances(
    employee_id: str | None = None,
    year: int = 2026,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    target_emp = employee_id or actor.employee_id
    rows = await db.fetch_all(
        """
        SELECT *, (allocated_days - used_days) AS remaining_days
        FROM leave_entitlements
        WHERE org_id = ? AND employee_id = ? AND year = ?
        ORDER BY leave_type
        """,
        (actor.org_id, target_emp, year),
    )
    return {"items": rows, "employee_id": target_emp, "year": year}


@router.get("/api/v1/leave/requests")
async def list_leave_requests(
    employee_id: str | None = None,
    status: str | None = None,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    where = ["r.org_id = ?"]
    params: list[object] = [actor.org_id]
    if employee_id:
        where.append("lr.employee_id = ?")
        params.append(employee_id)
    if status:
        where.append("r.status = ?")
        params.append(status)

    rows = await db.fetch_all(
        f"""
        SELECT r.id AS request_id, r.subject, r.status, r.version, r.created_at, r.decided_at,
               lr.employee_id, e.full_name AS employee_name, lr.leave_type, lr.start_date, lr.end_date, lr.days_charged, lr.private_note
        FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        JOIN employees e ON e.id = lr.employee_id
        WHERE {' AND '.join(where)}
        ORDER BY lr.start_date DESC
        """,
        params,
    )
    is_hr = "hr" in actor.roles
    for row in rows:
        if not is_hr and row["employee_id"] != actor.employee_id:
            row["private_note"] = None
    return {"items": rows}


@router.post("/api/v1/leave/requests", status_code=201)
async def submit_leave_request(
    payload: LeaveCreateRequest,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=422, detail="end_date must be >= start_date")

    working_days, holidays = await _calendar_context(db, actor.org_id)
    shift_rows = await db.fetch_all(
        "SELECT local_date FROM shifts WHERE org_id = ? AND employee_id = ? AND local_date BETWEEN ? AND ?",
        (actor.org_id, actor.employee_id, payload.start_date, payload.end_date),
    )
    scheduled_dates = {r["local_date"] for r in shift_rows} if shift_rows else None
    charged_dates = iter_workdays(
        payload.start_date,
        payload.end_date,
        working_weekdays=working_days,
        holidays=holidays,
        scheduled_dates=scheduled_dates,
    )
    days_charged = len(charged_dates)
    if days_charged <= 0:
        raise HTTPException(status_code=422, detail="Selected range contains zero scheduled workdays")

    # Check overlapping pending/approved leave
    overlap = await db.fetch_one(
        """
        SELECT r.id FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        WHERE lr.employee_id = ? AND r.status IN ('pending', 'approved')
          AND lr.start_date <= ? AND lr.end_date >= ?
        """,
        (actor.employee_id, payload.end_date, payload.start_date),
    )
    if overlap:
        raise HTTPException(status_code=409, detail="Overlapping leave request already exists")

    year = int(payload.start_date[:4])
    ent = await db.fetch_one(
        "SELECT * FROM leave_entitlements WHERE org_id = ? AND employee_id = ? AND year = ? AND leave_type = ?",
        (actor.org_id, actor.employee_id, year, payload.leave_type),
    )
    if not ent or (int(ent["allocated_days"]) - int(ent["used_days"])) < days_charged:
        raise HTTPException(status_code=422, detail="Insufficient leave balance")

    emp = await db.fetch_one("SELECT manager_id FROM employees WHERE id = ?", (actor.employee_id,))
    approver_emp_id = emp["manager_id"] if emp and emp["manager_id"] else None
    req_id = new_id("req")
    now_iso = now_utc_iso()
    subject = f"{payload.leave_type.title()} leave ({payload.start_date} to {payload.end_date})"

    stmts = [
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, idempotency_key, created_at)
            VALUES (?, ?, 'leave', ?, ?, 'manager', ?, 'pending', 1, ?, ?)
            """,
            (req_id, actor.org_id, subject, actor.employee_id, approver_emp_id, payload.idempotency_key, now_iso),
        ),
        db.prepare(
            """
            INSERT INTO leave_requests (request_id, employee_id, leave_type, start_date, end_date, days_charged, private_note)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (req_id, actor.employee_id, payload.leave_type, payload.start_date, payload.end_date, days_charged, payload.private_note),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="leave_request",
            object_id=req_id,
            action="submit",
            changed_fields=["start_date", "end_date", "days_charged"],
        ),
    ]
    if approver_emp_id:
        mgr_acc = await db.fetch_one("SELECT id FROM accounts WHERE employee_id = ?", (approver_emp_id,))
        if mgr_acc:
            stmts.append(
                build_notification_stmt(
                    db,
                    org_id=actor.org_id,
                    recipient_account_id=mgr_acc["id"],
                    kind="leave_submitted",
                    title=f"{actor.full_name} requested {days_charged}d {payload.leave_type} leave ({payload.start_date})",
                    link_path=f"/requests?id={req_id}",
                )
            )
    await db.batch(stmts)
    return {"request_id": req_id, "days_charged": days_charged, "status": "pending", "version": 1}


@router.get("/api/v1/leave/requests/{request_id}/impact")
async def leave_impact(request_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    lr = await db.fetch_one(
        """
        SELECT lr.*, e.team_id, t.min_staff_per_day, t.name AS team_name
        FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        JOIN employees e ON e.id = lr.employee_id
        JOIN teams t ON t.id = e.team_id
        WHERE lr.request_id = ? AND r.org_id = ?
        """,
        (request_id, actor.org_id),
    )
    if not lr:
        raise HTTPException(status_code=404, detail="Leave request not found")

    overlapping_absences = await db.fetch_all(
        """
        SELECT lr.request_id, lr.employee_id, e.full_name, lr.start_date, lr.end_date, r.status
        FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        JOIN employees e ON e.id = lr.employee_id
        WHERE e.team_id = ? AND lr.employee_id != ? AND r.status = 'approved'
          AND lr.start_date <= ? AND lr.end_date >= ?
        """,
        (lr["team_id"], lr["employee_id"], lr["end_date"], lr["start_date"]),
    )
    at_risk_tasks = await db.fetch_all(
        """
        SELECT id, title, priority, status, due_date
        FROM tasks
        WHERE org_id = ? AND owner_id = ? AND status != 'done' AND due_date BETWEEN ? AND ?
        ORDER BY due_date ASC
        """,
        (actor.org_id, lr["employee_id"], lr["start_date"], lr["end_date"]),
    )
    scheduled_row = await db.fetch_one(
        "SELECT COUNT(DISTINCT employee_id) AS cnt FROM shifts WHERE org_id = ? AND team_id = ? AND local_date BETWEEN ? AND ?",
        (actor.org_id, lr["team_id"], lr["start_date"], lr["end_date"]),
    )
    active_team_count_row = await db.fetch_one(
        "SELECT COUNT(*) AS cnt FROM employees WHERE team_id = ? AND status = 'active'",
        (lr["team_id"],),
    )
    scheduled_cnt = int(scheduled_row["cnt"]) if scheduled_row else 0
    team_size = scheduled_cnt if scheduled_cnt > 0 else (int(active_team_count_row["cnt"]) if active_team_count_row else 0)
    absent_ids = {a["employee_id"] for a in overlapping_absences} | {lr["employee_id"]}
    projected_available = max(0, team_size - len(absent_ids))
    return {
        "request_id": request_id,
        "days_charged": lr["days_charged"],
        "team_name": lr["team_name"],
        "min_staff_per_day": lr["min_staff_per_day"],
        "projected_available": projected_available,
        "causes_coverage_gap": projected_available < int(lr["min_staff_per_day"]),
        "overlapping_absences": overlapping_absences,
        "at_risk_tasks": at_risk_tasks,
    }


@router.post("/api/v1/leave/requests/{request_id}/withdraw")
async def withdraw_leave(request_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    res = await db.batch([
        db.prepare(
            """
            UPDATE requests SET status = 'withdrawn', version = version + 1, decided_at = ?
            WHERE id = ? AND org_id = ? AND requester_employee_id = ? AND kind = 'leave' AND status = 'pending'
            """,
            (now_utc_iso(), request_id, actor.org_id, actor.employee_id),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="leave_request",
            object_id=request_id,
            action="withdraw",
            changed_fields=["status"],
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Only your own pending leave requests can be withdrawn")
    return {"request_id": request_id, "status": "withdrawn"}


@router.post("/api/v1/leave/requests/{request_id}/cancel")
async def cancel_approved_leave(
    request_id: str,
    actor: Actor = Depends(require_roles("hr")),
    db: D1Client = Depends(get_db),
):
    lr = await db.fetch_one(
        """
        SELECT lr.*, r.status, r.version
        FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        WHERE lr.request_id = ? AND r.org_id = ?
        """,
        (request_id, actor.org_id),
    )
    if not lr or lr["status"] != "approved":
        raise HTTPException(status_code=409, detail="Only approved leave can be cancelled")
    today = now_ist_date()
    if lr["start_date"] <= today:
        raise HTTPException(status_code=409, detail="Cannot cancel leave that has already started")

    year = int(lr["start_date"][:4])
    now_iso = now_utc_iso()
    res = await db.batch([
        db.prepare(
            "UPDATE requests SET status = 'cancelled', version = version + 1, decided_at = ? WHERE id = ? AND status = 'approved' AND version = ?",
            (now_iso, request_id, lr["version"]),
        ),
        db.prepare(
            """
            UPDATE leave_entitlements
            SET used_days = MAX(0, used_days - ?)
            WHERE org_id = ? AND employee_id = ? AND year = ? AND leave_type = ?
              AND EXISTS (SELECT 1 FROM requests WHERE id = ? AND status = 'cancelled' AND decided_at = ?)
            """,
            (lr["days_charged"], actor.org_id, lr["employee_id"], year, lr["leave_type"], request_id, now_iso),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="leave_request",
            object_id=request_id,
            action="cancel_approved",
            changed_fields=["status", "used_days"],
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Leave status changed concurrently")
    return {"request_id": request_id, "status": "cancelled", "restored_days": lr["days_charged"]}
