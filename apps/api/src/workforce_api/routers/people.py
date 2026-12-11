from __future__ import annotations

import json
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt
from workforce_api.db import D1Client, new_id, now_utc_iso
from workforce_api.security import Actor, get_current_actor, get_db, require_roles

router = APIRouter(prefix="/api/v1/people", tags=["people"])


class EmployeeCreate(BaseModel):
    team_id: str
    employee_code: str
    full_name: str
    email: str
    title: str
    manager_id: str | None = None
    start_date: str
    phone: str | None = None
    work_location: str = "Bengaluru HQ"


class EmployeeUpdate(BaseModel):
    team_id: str | None = None
    title: str | None = None
    manager_id: str | None = None
    phone: str | None = None
    work_location: str | None = None
    end_date: str | None = None


class RoleAssignmentItem(BaseModel):
    role: str
    scope_type: str = "org"
    scope_id: str | None = None


class RoleUpdateRequest(BaseModel):
    account_id: str
    assignments: list[RoleAssignmentItem]


class CalendarUpdateRequest(BaseModel):
    working_days: list[int]
    shift_start_local: str
    shift_end_local: str


class HolidayCreateRequest(BaseModel):
    local_date: str
    name: str


@router.get("/teams")
async def list_teams(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT t.id, t.name, t.min_staff_per_day, t.lead_employee_id,
               e.full_name AS lead_name,
               (SELECT COUNT(*) FROM employees m WHERE m.team_id = t.id AND m.status = 'active') AS active_members
        FROM teams t
        LEFT JOIN employees e ON e.id = t.lead_employee_id
        WHERE t.org_id = ?
        ORDER BY t.name
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.get("/employees")
async def list_employees(
    team_id: str | None = None,
    status: str | None = "active",
    q: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    where = ["e.org_id = ?"]
    params: list[object] = [actor.org_id]
    if team_id:
        where.append("e.team_id = ?")
        params.append(team_id)
    if status and status != "all":
        where.append("e.status = ?")
        params.append(status)
    if q:
        where.append("(LOWER(e.full_name) LIKE ? OR LOWER(e.email) LIKE ? OR LOWER(e.title) LIKE ?)")
        like = f"%{q.strip().lower()}%"
        params.extend([like, like, like])

    offset = (page - 1) * page_size
    sql = f"""
        SELECT e.id, e.team_id, t.name AS team_name, e.employee_code, e.full_name, e.email,
               e.title, e.manager_id, m.full_name AS manager_name, e.start_date, e.end_date,
               e.status, e.phone, e.work_location
        FROM employees e
        JOIN teams t ON t.id = e.team_id
        LEFT JOIN employees m ON m.id = e.manager_id
        WHERE {' AND '.join(where)}
        ORDER BY e.employee_code
        LIMIT ? OFFSET ?
    """
    rows = await db.fetch_all(sql, (*params, page_size, offset))
    total_row = await db.fetch_one(f"SELECT COUNT(*) AS cnt FROM employees e WHERE {' AND '.join(where)}", params)
    return {"items": rows, "total": total_row["cnt"] if total_row else 0, "page": page, "page_size": page_size}


@router.get("/org-chart")
async def org_chart(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT e.id, e.full_name, e.title, e.team_id, t.name AS team_name, e.manager_id, e.status
        FROM employees e
        JOIN teams t ON t.id = e.team_id
        WHERE e.org_id = ? AND e.status = 'active'
        ORDER BY e.employee_code
        """,
        (actor.org_id,),
    )
    return {"nodes": rows}


@router.get("/employees/{employee_id}")
async def get_employee(employee_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    emp = await db.fetch_one(
        """
        SELECT e.*, t.name AS team_name, m.full_name AS manager_name, a.id AS account_id, a.is_active
        FROM employees e
        JOIN teams t ON t.id = e.team_id
        LEFT JOIN employees m ON m.id = e.manager_id
        LEFT JOIN accounts a ON a.employee_id = e.id
        WHERE e.id = ? AND e.org_id = ?
        """,
        (employee_id, actor.org_id),
    )
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    roles = []
    if emp["account_id"]:
        roles = await db.fetch_all(
            "SELECT role, scope_type, scope_id FROM role_assignments WHERE account_id = ?",
            (emp["account_id"],),
        )
    return {**emp, "role_assignments": roles}


@router.post("/employees", status_code=201)
async def create_employee(
    payload: EmployeeCreate,
    actor: Actor = Depends(require_roles("hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    emp_id = new_id("emp")
    await db.batch([
        db.prepare(
            """
            INSERT INTO employees (id, org_id, team_id, employee_code, full_name, email, title, manager_id, start_date, end_date, status, phone, work_location)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'active', ?, ?)
            """,
            (
                emp_id,
                actor.org_id,
                payload.team_id,
                payload.employee_code,
                payload.full_name,
                payload.email.lower(),
                payload.title,
                payload.manager_id,
                payload.start_date,
                payload.phone,
                payload.work_location,
            ),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="employee",
            object_id=emp_id,
            action="create",
            changed_fields=["employee_code", "full_name", "team_id", "title"],
        ),
    ])
    return {"id": emp_id}


@router.patch("/employees/{employee_id}")
async def update_employee(
    employee_id: str,
    payload: EmployeeUpdate,
    actor: Actor = Depends(require_roles("hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    existing = await db.fetch_one("SELECT * FROM employees WHERE id = ? AND org_id = ?", (employee_id, actor.org_id))
    if not existing:
        raise HTTPException(status_code=404, detail="Employee not found")
    updates = payload.model_dump(exclude_unset=True)
    for nullable_key in ("manager_id", "phone", "end_date"):
        if nullable_key in updates and updates[nullable_key] == "":
            updates[nullable_key] = None
    if not updates:
        return {"id": employee_id, "updated": False}
    set_clauses = [f"{k} = ?" for k in updates]
    params = [*updates.values(), employee_id, actor.org_id]
    await db.batch([
        db.prepare(f"UPDATE employees SET {', '.join(set_clauses)} WHERE id = ? AND org_id = ?", params),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="employee",
            object_id=employee_id,
            action="update",
            changed_fields=list(updates.keys()),
        ),
    ])
    return {"id": employee_id, "updated": True}


@router.post("/employees/{employee_id}/archive")
async def archive_employee(
    employee_id: str,
    end_date: str | None = None,
    actor: Actor = Depends(require_roles("hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    emp = await db.fetch_one("SELECT * FROM employees WHERE id = ? AND org_id = ?", (employee_id, actor.org_id))
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee_id == actor.employee_id:
        raise HTTPException(status_code=409, detail="Cannot archive your own active account")
    now_iso = now_utc_iso()
    effective_end = end_date or emp["end_date"] or now_iso[:10]
    await db.batch([
        db.prepare(
            "UPDATE employees SET status = 'archived', end_date = ? WHERE id = ? AND org_id = ?",
            (effective_end, employee_id, actor.org_id),
        ),
        db.prepare("UPDATE accounts SET is_active = 0 WHERE employee_id = ? AND org_id = ?", (employee_id, actor.org_id)),
        db.prepare(
            "UPDATE sessions SET revoked_at = ? WHERE account_id IN (SELECT id FROM accounts WHERE employee_id = ?) AND revoked_at IS NULL",
            (now_iso, employee_id),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="employee",
            object_id=employee_id,
            action="archive",
            changed_fields=["status", "end_date", "sessions.revoked_at"],
        ),
    ])
    return {"id": employee_id, "status": "archived", "end_date": effective_end}


@router.get("/roles")
async def list_roles(actor: Actor = Depends(require_roles("org_admin")), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT a.id AS account_id, a.email, a.is_active, e.id AS employee_id, e.full_name,
               ra.id AS assignment_id, ra.role, ra.scope_type, ra.scope_id
        FROM accounts a
        JOIN employees e ON e.id = a.employee_id
        LEFT JOIN role_assignments ra ON ra.account_id = a.id
        WHERE a.org_id = ?
        ORDER BY e.employee_code, ra.role
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.put("/roles")
async def update_roles(
    payload: RoleUpdateRequest,
    actor: Actor = Depends(require_roles("org_admin")),
    db: D1Client = Depends(get_db),
):
    acc = await db.fetch_one("SELECT id FROM accounts WHERE id = ? AND org_id = ?", (payload.account_id, actor.org_id))
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")
    stmts = [db.prepare("DELETE FROM role_assignments WHERE account_id = ? AND org_id = ?", (payload.account_id, actor.org_id))]
    for item in payload.assignments:
        stmts.append(
            db.prepare(
                "INSERT INTO role_assignments (id, org_id, account_id, role, scope_type, scope_id) VALUES (?, ?, ?, ?, ?, ?)",
                (new_id("ra"), actor.org_id, payload.account_id, item.role, item.scope_type, item.scope_id),
            )
        )
    stmts.append(
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="account_roles",
            object_id=payload.account_id,
            action="replace",
            changed_fields=[a.role for a in payload.assignments],
        )
    )
    await db.batch(stmts)
    return {"account_id": payload.account_id, "roles": [a.role for a in payload.assignments]}


@router.get("/calendar")
async def get_calendar(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    cal = await db.fetch_one("SELECT * FROM work_calendars WHERE org_id = ? LIMIT 1", (actor.org_id,))
    holidays = await db.fetch_all("SELECT * FROM holidays WHERE org_id = ? ORDER BY local_date", (actor.org_id,))
    return {
        "calendar": {
            "id": cal["id"],
            "name": cal["name"],
            "working_days": json.loads(cal["working_days_json"]),
            "shift_start_local": cal["shift_start_local"],
            "shift_end_local": cal["shift_end_local"],
        }
        if cal
        else None,
        "holidays": holidays,
    }


@router.put("/calendar")
async def update_calendar(
    payload: CalendarUpdateRequest,
    actor: Actor = Depends(require_roles("org_admin", "hr")),
    db: D1Client = Depends(get_db),
):
    await db.execute(
        "UPDATE work_calendars SET working_days_json = ?, shift_start_local = ?, shift_end_local = ? WHERE org_id = ?",
        (json.dumps(sorted(set(payload.working_days))), payload.shift_start_local, payload.shift_end_local, actor.org_id),
    )
    return {"updated": True}


@router.post("/holidays", status_code=201)
async def add_holiday(
    payload: HolidayCreateRequest,
    actor: Actor = Depends(require_roles("org_admin", "hr")),
    db: D1Client = Depends(get_db),
):
    hid = new_id("hol")
    await db.execute(
        "INSERT INTO holidays (id, org_id, local_date, name) VALUES (?, ?, ?, ?)",
        (hid, actor.org_id, payload.local_date, payload.name),
    )
    return {"id": hid, "local_date": payload.local_date, "name": payload.name}


@router.delete("/holidays/{holiday_id}")
async def remove_holiday(
    holiday_id: str,
    actor: Actor = Depends(require_roles("org_admin", "hr")),
    db: D1Client = Depends(get_db),
):
    deleted = await db.execute("DELETE FROM holidays WHERE id = ? AND org_id = ?", (holiday_id, actor.org_id))
    if not deleted:
        raise HTTPException(status_code=404, detail="Holiday not found")
    return {"deleted": True}
