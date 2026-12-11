from __future__ import annotations

import json
import re
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt, build_notification_stmt
from workforce_api.db import D1Client, new_id, now_ist_date, now_utc_iso
from workforce_api.security import Actor, get_current_actor, get_db, is_manager_of, require_roles

router = APIRouter(prefix="/api/v1/work", tags=["work"])

MENTION_RE = re.compile(r"@(emp_[a-zA-Z0-9_]+|[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+)")


class TaskCreate(BaseModel):
    project_id: str
    team_id: str
    title: str
    description: str = ""
    owner_id: str | None = None
    priority: str = "medium"
    due_date: str


class TaskUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    owner_id: str | None = None
    priority: str | None = None
    status: str | None = None
    due_date: str | None = None
    expected_version: int


class CommentCreate(BaseModel):
    body: str


class RecurringTemplateCreate(BaseModel):
    project_id: str
    team_id: str
    title: str
    description: str = ""
    priority: str = "medium"
    assignee_id: str | None = None
    cadence: str
    weekdays: list[int] | None = None
    day_of_month: int | None = None


class RecurringTemplateUpdate(BaseModel):
    title: str | None = None
    priority: str | None = None
    assignee_id: str | None = None
    weekdays: list[int] | None = None
    day_of_month: int | None = None
    active: bool | None = None


class ShiftUpsert(BaseModel):
    local_date: str
    start_time: str = "09:30"
    end_time: str = "18:30"
    work_mode: str = "office"


@router.get("/projects")
async def list_projects(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT p.*, t.name AS team_name
        FROM projects p
        JOIN teams t ON t.id = p.team_id
        WHERE p.org_id = ?
        ORDER BY p.name
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.get("/tasks")
async def list_tasks(
    team_id: str | None = None,
    owner_id: str | None = None,
    status: str | None = None,
    overdue: bool = False,
    due_from: str | None = None,
    due_to: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    where = ["t.org_id = ?"]
    params: list[object] = [actor.org_id]
    if team_id:
        where.append("t.team_id = ?")
        params.append(team_id)
    if owner_id == "unassigned":
        where.append("t.owner_id IS NULL")
    elif owner_id:
        where.append("t.owner_id = ?")
        params.append(owner_id)
    if status:
        where.append("t.status = ?")
        params.append(status)
    if overdue:
        where.append("t.due_date < ? AND t.status != 'done'")
        params.append(now_ist_date())
    if due_from:
        where.append("t.due_date >= ?")
        params.append(due_from)
    if due_to:
        where.append("t.due_date <= ?")
        params.append(due_to)

    offset = (page - 1) * page_size
    sql = f"""
        SELECT t.*, e.full_name AS owner_name, p.name AS project_name, tm.name AS team_name
        FROM tasks t
        LEFT JOIN employees e ON e.id = t.owner_id
        JOIN projects p ON p.id = t.project_id
        JOIN teams tm ON tm.id = t.team_id
        WHERE {' AND '.join(where)}
        ORDER BY t.due_date ASC, t.created_at DESC
        LIMIT ? OFFSET ?
    """
    rows = await db.fetch_all(sql, (*params, page_size, offset))
    total = await db.fetch_one(f"SELECT COUNT(*) AS cnt FROM tasks t WHERE {' AND '.join(where)}", params)
    return {"items": rows, "total": total["cnt"] if total else 0, "page": page, "page_size": page_size}


@router.get("/tasks/{task_id}")
async def get_task(task_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    task = await db.fetch_one(
        """
        SELECT t.*, e.full_name AS owner_name, p.name AS project_name
        FROM tasks t
        LEFT JOIN employees e ON e.id = t.owner_id
        JOIN projects p ON p.id = t.project_id
        WHERE t.id = ? AND t.org_id = ?
        """,
        (task_id, actor.org_id),
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    comments = await db.fetch_all(
        """
        SELECT c.*, e.full_name AS author_name
        FROM task_comments c
        JOIN employees e ON e.id = c.author_employee_id
        WHERE c.task_id = ?
        ORDER BY c.created_at ASC
        """,
        (task_id,),
    )
    return {**task, "comments": comments}


@router.post("/tasks", status_code=201)
async def create_task(payload: TaskCreate, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    tid = new_id("task")
    now_iso = now_utc_iso()
    stmts = [
        db.prepare(
            """
            INSERT INTO tasks (id, org_id, project_id, team_id, title, description, owner_id, priority, status, due_date, version, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, 1, ?, ?)
            """,
            (tid, actor.org_id, payload.project_id, payload.team_id, payload.title, payload.description, payload.owner_id, payload.priority, payload.due_date, now_iso, now_iso),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="task",
            object_id=tid,
            action="create",
            changed_fields=["title", "owner_id", "due_date"],
        ),
    ]
    if payload.owner_id and payload.owner_id != actor.employee_id:
        acc = await db.fetch_one("SELECT id FROM accounts WHERE employee_id = ?", (payload.owner_id,))
        if acc:
            stmts.append(
                build_notification_stmt(
                    db,
                    org_id=actor.org_id,
                    recipient_account_id=acc["id"],
                    kind="task_assigned",
                    title=f"{actor.full_name} assigned you: {payload.title}",
                    link_path=f"/work?task={tid}",
                )
            )
    await db.batch(stmts)
    return {"id": tid, "version": 1}


@router.patch("/tasks/{task_id}")
async def update_task(
    task_id: str,
    payload: TaskUpdate,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    task = await db.fetch_one("SELECT * FROM tasks WHERE id = ? AND org_id = ?", (task_id, actor.org_id))
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if task["owner_id"] != actor.employee_id and not is_manager_of(actor, task["team_id"], None):
        raise HTTPException(status_code=403, detail="Only task owner or manager can update task")

    updates = payload.model_dump(exclude_unset=True, exclude={"expected_version"})
    if "owner_id" in updates and updates["owner_id"] == "":
        updates["owner_id"] = None
    if not updates:
        return {"id": task_id, "version": task["version"]}
    updates["updated_at"] = now_utc_iso()
    set_clauses = [f"{k} = ?" for k in updates] + ["version = version + 1"]
    params = [*updates.values(), task_id, actor.org_id, payload.expected_version]

    stmts = [
        db.prepare(
            f"UPDATE tasks SET {', '.join(set_clauses)} WHERE id = ? AND org_id = ? AND version = ?",
            params,
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="task",
            object_id=task_id,
            action="update",
            changed_fields=list(updates.keys()),
        ),
    ]
    res = await db.batch(stmts)
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Task was modified by someone else; reload and retry")

    if payload.owner_id and payload.owner_id != task["owner_id"] and payload.owner_id != actor.employee_id:
        acc = await db.fetch_one("SELECT id FROM accounts WHERE employee_id = ?", (payload.owner_id,))
        if acc:
            await db.batch([
                build_notification_stmt(
                    db,
                    org_id=actor.org_id,
                    recipient_account_id=acc["id"],
                    kind="task_reassigned",
                    title=f"{actor.full_name} reassigned task to you: {task['title']}",
                    link_path=f"/work?task={task_id}",
                )
            ])
    return {"id": task_id, "version": payload.expected_version + 1}


@router.post("/tasks/{task_id}/comments", status_code=201)
async def add_comment(
    task_id: str,
    payload: CommentCreate,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    task = await db.fetch_one("SELECT id, title FROM tasks WHERE id = ? AND org_id = ?", (task_id, actor.org_id))
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    tokens = MENTION_RE.findall(payload.body)
    mentioned_emp_ids: list[str] = []
    stmts = []
    for tok in set(tokens):
        emp = await db.fetch_one(
            "SELECT e.id, a.id AS account_id FROM employees e JOIN accounts a ON a.employee_id = e.id WHERE e.org_id = ? AND (e.id = ? OR LOWER(e.email) = ?)",
            (actor.org_id, tok, tok.lower()),
        )
        if emp:
            mentioned_emp_ids.append(emp["id"])
            if emp["account_id"] != actor.account_id:
                stmts.append(
                    build_notification_stmt(
                        db,
                        org_id=actor.org_id,
                        recipient_account_id=emp["account_id"],
                        kind="mention",
                        title=f"{actor.full_name} mentioned you on {task['title']}",
                        link_path=f"/work?task={task_id}",
                    )
                )

    cid = new_id("tcom")
    stmts.insert(
        0,
        db.prepare(
            "INSERT INTO task_comments (id, task_id, author_employee_id, body, mentioned_employee_ids_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (cid, task_id, actor.employee_id, payload.body, json.dumps(mentioned_emp_ids), now_utc_iso()),
        ),
    )
    await db.batch(stmts)
    return {"id": cid, "mentioned_employee_ids": mentioned_emp_ids}


@router.get("/recurring-templates")
async def list_recurring(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT r.*, p.name AS project_name, e.full_name AS assignee_name
        FROM recurring_templates r
        JOIN projects p ON p.id = r.project_id
        LEFT JOIN employees e ON e.id = r.assignee_id
        WHERE r.org_id = ?
        ORDER BY r.title
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.post("/recurring-templates", status_code=201)
async def create_recurring(
    payload: RecurringTemplateCreate,
    actor: Actor = Depends(require_roles("manager", "hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    rid = new_id("rec")
    await db.execute(
        """
        INSERT INTO recurring_templates (id, org_id, project_id, team_id, title, description, priority, assignee_id, cadence, weekdays_json, day_of_month, active, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        """,
        (
            rid,
            actor.org_id,
            payload.project_id,
            payload.team_id,
            payload.title,
            payload.description,
            payload.priority,
            payload.assignee_id,
            payload.cadence,
            json.dumps(payload.weekdays) if payload.weekdays is not None else None,
            payload.day_of_month,
            now_utc_iso(),
        ),
    )
    return {"id": rid}


@router.patch("/recurring-templates/{template_id}")
async def update_recurring(
    template_id: str,
    payload: RecurringTemplateUpdate,
    actor: Actor = Depends(require_roles("manager", "hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    existing = await db.fetch_one("SELECT id FROM recurring_templates WHERE id = ? AND org_id = ?", (template_id, actor.org_id))
    if not existing:
        raise HTTPException(status_code=404, detail="Template not found")
    updates = payload.model_dump(exclude_none=True)
    if "weekdays" in updates:
        updates["weekdays_json"] = json.dumps(updates.pop("weekdays"))
    if "active" in updates:
        updates["active"] = 1 if updates["active"] else 0
    updates["updated_at"] = now_utc_iso()
    set_clauses = [f"{k} = ?" for k in updates]
    await db.execute(
        f"UPDATE recurring_templates SET {', '.join(set_clauses)} WHERE id = ? AND org_id = ?",
        (*updates.values(), template_id, actor.org_id),
    )
    return {"id": template_id, "updated": True}


@router.get("/shifts")
async def list_shifts(
    team_id: str | None = None,
    employee_id: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    where = ["s.org_id = ?"]
    params: list[object] = [actor.org_id]
    if team_id:
        where.append("s.team_id = ?")
        params.append(team_id)
    if employee_id:
        where.append("s.employee_id = ?")
        params.append(employee_id)
    if date_from:
        where.append("s.local_date >= ?")
        params.append(date_from)
    if date_to:
        where.append("s.local_date <= ?")
        params.append(date_to)
    rows = await db.fetch_all(
        f"""
        SELECT s.*, e.full_name AS employee_name, t.name AS team_name
        FROM shifts s
        JOIN employees e ON e.id = s.employee_id
        JOIN teams t ON t.id = s.team_id
        WHERE {' AND '.join(where)}
        ORDER BY s.local_date ASC, e.full_name ASC
        """,
        params,
    )
    return {"items": rows}


@router.put("/shifts/{shift_id}")
async def update_shift(
    shift_id: str,
    payload: ShiftUpsert,
    actor: Actor = Depends(require_roles("manager", "hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    sh = await db.fetch_one("SELECT * FROM shifts WHERE id = ? AND org_id = ?", (shift_id, actor.org_id))
    if not sh:
        raise HTTPException(status_code=404, detail="Shift not found")
    await db.batch([
        db.prepare(
            "UPDATE shifts SET local_date = ?, start_time = ?, end_time = ?, work_mode = ?, version = version + 1 WHERE id = ? AND org_id = ?",
            (payload.local_date, payload.start_time, payload.end_time, payload.work_mode, shift_id, actor.org_id),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="shift",
            object_id=shift_id,
            action="update",
            changed_fields=["local_date", "start_time", "end_time", "work_mode"],
        ),
    ])
    return {"id": shift_id, "version": int(sh["version"]) + 1}
