from __future__ import annotations

import datetime as dt
import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt, build_notification_stmt
from workforce_api.db import D1Client, new_id, now_utc_iso, paise_to_str, str_to_paise
from workforce_api.security import Actor, get_current_actor, get_db, require_roles

router = APIRouter(tags=["office_services"])


class TicketCreate(BaseModel):
    category: str  # hr | it | facilities
    subject: str
    description: str


class TicketUpdate(BaseModel):
    assignee_employee_id: str | None = None
    status: str | None = None  # pending | in_progress | resolved
    resolution: str | None = None


class TicketCommentCreate(BaseModel):
    body: str


class ExpenseCreate(BaseModel):
    amount_inr: str
    category: str
    expense_date: str
    description: str = ""
    receipt_attachment_id: str | None = None


class ReimburseRequest(BaseModel):
    reimbursement_ref: str


class LoanCreate(BaseModel):
    asset_id: str
    due_date: str


class LifecycleStart(BaseModel):
    employee_id: str
    template_id: str
    anchor_date: str


class PolicyVersionCreate(BaseModel):
    version_label: str
    summary: str
    attachment_id: str | None = None


# ---- Tickets ----
@router.get("/api/v1/tickets")
async def list_tickets(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    where = ["r.org_id = ?"]
    params: list[object] = [actor.org_id]
    if not actor.roles.intersection({"office_services", "hr", "org_admin"}):
        where.append("r.requester_employee_id = ?")
        params.append(actor.employee_id)
    rows = await db.fetch_all(
        f"""
        SELECT r.id AS request_id, r.subject, r.status, r.created_at, r.requester_employee_id,
               req.full_name AS requester_name, t.category, t.assignee_employee_id,
               ass.full_name AS assignee_name, t.description, t.resolution
        FROM tickets t
        JOIN requests r ON r.id = t.request_id
        JOIN employees req ON req.id = r.requester_employee_id
        LEFT JOIN employees ass ON ass.id = t.assignee_employee_id
        WHERE {' AND '.join(where)}
        ORDER BY r.created_at DESC
        """,
        params,
    )
    return {"items": rows}


@router.post("/api/v1/tickets", status_code=201)
async def create_ticket(payload: TicketCreate, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    if payload.category not in {"hr", "it", "facilities"}:
        raise HTTPException(status_code=422, detail="Invalid ticket category")
    approver_role = "hr" if payload.category == "hr" else "office_services"
    req_id = new_id("req")
    now_iso = now_utc_iso()
    await db.batch([
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, created_at)
            VALUES (?, ?, 'ticket', ?, ?, ?, NULL, 'pending', 1, ?)
            """,
            (req_id, actor.org_id, payload.subject, actor.employee_id, approver_role, now_iso),
        ),
        db.prepare(
            "INSERT INTO tickets (request_id, category, assignee_employee_id, description, resolution) VALUES (?, ?, NULL, ?, '')",
            (req_id, payload.category, payload.description),
        ),
    ])
    return {"request_id": req_id, "status": "pending", "category": payload.category}


@router.patch("/api/v1/tickets/{request_id}")
async def update_ticket(
    request_id: str,
    payload: TicketUpdate,
    actor: Actor = Depends(require_roles("office_services", "hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    t = await db.fetch_one("SELECT t.*, r.org_id FROM tickets t JOIN requests r ON r.id = t.request_id WHERE t.request_id = ? AND r.org_id = ?", (request_id, actor.org_id))
    if not t:
        raise HTTPException(status_code=404, detail="Ticket not found")
    stmts = []
    assignee = payload.assignee_employee_id or None if payload.assignee_employee_id is not None else None
    if payload.assignee_employee_id == "":
        stmts.append(db.prepare("UPDATE tickets SET assignee_employee_id = NULL WHERE request_id = ?", (request_id,)))
        if payload.resolution is not None:
            stmts.append(db.prepare("UPDATE tickets SET resolution = ? WHERE request_id = ?", (payload.resolution, request_id)))
    elif assignee is not None or payload.resolution is not None:
        stmts.append(
            db.prepare(
                "UPDATE tickets SET assignee_employee_id = COALESCE(?, assignee_employee_id), resolution = COALESCE(?, resolution) WHERE request_id = ?",
                (assignee, payload.resolution, request_id),
            )
        )
    if payload.status is not None:
        decided = now_utc_iso() if payload.status == "resolved" else None
        stmts.append(
            db.prepare(
                "UPDATE requests SET status = ?, decided_at = COALESCE(?, decided_at), version = version + 1 WHERE id = ?",
                (payload.status, decided, request_id),
            )
        )
    if stmts:
        await db.batch(stmts)
    return {"request_id": request_id, "updated": True}


@router.get("/api/v1/tickets/{request_id}/comments")
async def list_ticket_comments(request_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT tc.*, e.full_name AS author_name
        FROM ticket_comments tc
        JOIN employees e ON e.id = tc.author_employee_id
        WHERE tc.ticket_request_id = ?
        ORDER BY tc.created_at ASC
        """,
        (request_id,),
    )
    return {"items": rows}


@router.post("/api/v1/tickets/{request_id}/comments", status_code=201)
async def add_ticket_comment(
    request_id: str,
    payload: TicketCommentCreate,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    cid = new_id("tc")
    await db.execute(
        "INSERT INTO ticket_comments (id, ticket_request_id, author_employee_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
        (cid, request_id, actor.employee_id, payload.body, now_utc_iso()),
    )
    return {"id": cid}


# ---- Expenses ----
@router.get("/api/v1/expenses")
async def list_expenses(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    where = ["r.org_id = ?"]
    params: list[object] = [actor.org_id]
    if not actor.roles.intersection({"finance", "org_admin"}):
        where.append("ex.employee_id = ?")
        params.append(actor.employee_id)
    rows = await db.fetch_all(
        f"""
        SELECT ex.*, r.subject, r.status, r.version, r.created_at, e.full_name AS employee_name
        FROM expenses ex
        JOIN requests r ON r.id = ex.request_id
        JOIN employees e ON e.id = ex.employee_id
        WHERE {' AND '.join(where)}
        ORDER BY r.created_at DESC
        """,
        params,
    )
    return {"items": [{**r, "amount_inr": paise_to_str(int(r["amount_paise"]))} for r in rows]}


@router.post("/api/v1/expenses", status_code=201)
async def submit_expense(payload: ExpenseCreate, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    amt = str_to_paise(payload.amount_inr)
    if amt <= 0:
        raise HTTPException(status_code=422, detail="Amount must be positive")
    req_id = new_id("req")
    now_iso = now_utc_iso()
    subject = payload.description.strip() or f"{payload.category} expense (INR {paise_to_str(amt)})"
    stmts = [
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, created_at)
            VALUES (?, ?, 'expense', ?, ?, 'finance', NULL, 'pending', 1, ?)
            """,
            (req_id, actor.org_id, subject, actor.employee_id, now_iso),
        ),
        db.prepare(
            """
            INSERT INTO expenses (request_id, employee_id, amount_paise, category, expense_date, receipt_attachment_id)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (req_id, actor.employee_id, amt, payload.category, payload.expense_date, payload.receipt_attachment_id),
        ),
    ]
    if payload.receipt_attachment_id:
        stmts.append(
            db.prepare(
                "UPDATE attachments SET owner_type = 'expense', owner_id = ? WHERE id = ? AND uploaded_by_account_id = ?",
                (req_id, payload.receipt_attachment_id, actor.account_id),
            )
        )
    await db.batch(stmts)
    return {"request_id": req_id, "amount_inr": paise_to_str(amt), "status": "pending"}


@router.post("/api/v1/expenses/{request_id}/reimburse")
async def reimburse_expense(
    request_id: str,
    payload: ReimburseRequest,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    ex = await db.fetch_one(
        "SELECT ex.*, r.status FROM expenses ex JOIN requests r ON r.id = ex.request_id WHERE ex.request_id = ? AND r.org_id = ?",
        (request_id, actor.org_id),
    )
    if not ex or ex["status"] != "approved":
        raise HTTPException(status_code=409, detail="Expense must be approved before recording reimbursement")
    now_iso = now_utc_iso()
    await db.batch([
        db.prepare(
            "UPDATE expenses SET reimbursed_at = ?, reimbursement_ref = ? WHERE request_id = ?",
            (now_iso, payload.reimbursement_ref.strip(), request_id),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="expense",
            object_id=request_id,
            action="reimburse",
            changed_fields=["reimbursed_at", "reimbursement_ref"],
        ),
    ])
    return {"request_id": request_id, "reimbursed_at": now_iso, "reimbursement_ref": payload.reimbursement_ref.strip()}


# ---- Assets & Equipment Loans ----
@router.get("/api/v1/assets")
async def list_assets(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT a.*, el.request_id AS active_loan_request_id, el.employee_id AS holder_employee_id,
               e.full_name AS holder_name, el.due_date AS loan_due_date, el.status AS loan_status
        FROM assets a
        LEFT JOIN equipment_loans el ON el.asset_id = a.id AND el.status IN ('approved', 'issued')
        LEFT JOIN employees e ON e.id = el.employee_id
        WHERE a.org_id = ?
        ORDER BY a.asset_tag
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.post("/api/v1/loans", status_code=201)
async def request_loan(payload: LoanCreate, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    asset = await db.fetch_one("SELECT * FROM assets WHERE id = ? AND org_id = ?", (payload.asset_id, actor.org_id))
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    if asset["status"] != "available":
        raise HTTPException(status_code=409, detail="Asset is not available for loan")

    req_id = new_id("req")
    now_iso = now_utc_iso()
    await db.batch([
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, created_at)
            VALUES (?, ?, 'equipment_loan', ?, ?, 'office_services', NULL, 'pending', 1, ?)
            """,
            (req_id, actor.org_id, f"Loan request: {asset['name']} ({asset['asset_tag']})", actor.employee_id, now_iso),
        ),
        db.prepare(
            "INSERT INTO equipment_loans (request_id, asset_id, employee_id, due_date, status) VALUES (?, ?, ?, ?, 'pending')",
            (req_id, asset["id"], actor.employee_id, payload.due_date),
        ),
    ])
    return {"request_id": req_id, "status": "pending"}


@router.post("/api/v1/loans/{request_id}/issue")
async def issue_loan(
    request_id: str,
    actor: Actor = Depends(require_roles("office_services", "org_admin")),
    db: D1Client = Depends(get_db),
):
    loan = await db.fetch_one(
        "SELECT el.*, r.org_id FROM equipment_loans el JOIN requests r ON r.id = el.request_id WHERE el.request_id = ? AND r.org_id = ?",
        (request_id, actor.org_id),
    )
    if not loan or loan["status"] != "approved":
        raise HTTPException(status_code=409, detail="Loan must be approved before issuing")
    now_iso = now_utc_iso()
    res = await db.batch([
        db.prepare("UPDATE equipment_loans SET status = 'issued', issued_at = ? WHERE request_id = ? AND status = 'approved'", (now_iso, request_id)),
        db.prepare(
            "UPDATE assets SET status = 'loaned' WHERE id = ? AND EXISTS (SELECT 1 FROM equipment_loans WHERE request_id = ? AND status = 'issued')",
            (loan["asset_id"], request_id),
        ),
        db.prepare("UPDATE requests SET status = 'issued' WHERE id = ?", (request_id,)),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Loan state changed concurrently")
    return {"request_id": request_id, "status": "issued", "issued_at": now_iso}


@router.post("/api/v1/loans/{request_id}/return")
async def return_loan(
    request_id: str,
    actor: Actor = Depends(require_roles("office_services", "org_admin")),
    db: D1Client = Depends(get_db),
):
    loan = await db.fetch_one(
        "SELECT el.*, r.org_id FROM equipment_loans el JOIN requests r ON r.id = el.request_id WHERE el.request_id = ? AND r.org_id = ?",
        (request_id, actor.org_id),
    )
    if not loan or loan["status"] != "issued":
        raise HTTPException(status_code=409, detail="Only issued loans can be returned")
    now_iso = now_utc_iso()
    res = await db.batch([
        db.prepare("UPDATE equipment_loans SET status = 'returned', returned_at = ? WHERE request_id = ? AND status = 'issued'", (now_iso, request_id)),
        db.prepare(
            "UPDATE assets SET status = 'available' WHERE id = ? AND EXISTS (SELECT 1 FROM equipment_loans WHERE request_id = ? AND status = 'returned')",
            (loan["asset_id"], request_id),
        ),
        db.prepare("UPDATE requests SET status = 'returned' WHERE id = ?", (request_id,)),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Loan return conflict")
    return {"request_id": request_id, "status": "returned", "returned_at": now_iso}


# ---- Onboarding & Offboarding ----
@router.get("/api/v1/lifecycle/templates")
async def list_lifecycle_templates(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all("SELECT * FROM lifecycle_templates WHERE org_id = ?", (actor.org_id,))
    return {"items": rows}


@router.get("/api/v1/lifecycle/instances")
async def list_lifecycle_instances(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    instances = await db.fetch_all(
        """
        SELECT li.*, e.full_name AS employee_name, lt.name AS template_name
        FROM lifecycle_instances li
        JOIN employees e ON e.id = li.employee_id
        JOIN lifecycle_templates lt ON lt.id = li.template_id
        WHERE li.org_id = ?
        ORDER BY li.anchor_date DESC
        """,
        (actor.org_id,),
    )
    for inst in instances:
        inst["tasks"] = await db.fetch_all(
            """
            SELECT ltk.*, e.full_name AS assignee_name
            FROM lifecycle_tasks ltk
            LEFT JOIN employees e ON e.id = ltk.assignee_employee_id
            WHERE ltk.instance_id = ?
            ORDER BY ltk.due_date ASC
            """,
            (inst["id"],),
        )
        if inst["kind"] == "offboarding":
            inst["active_equipment_loans"] = await db.fetch_all(
                """
                SELECT el.request_id, a.asset_tag, a.name AS asset_name, el.due_date, el.status
                FROM equipment_loans el
                JOIN assets a ON a.id = el.asset_id
                WHERE el.employee_id = ? AND el.status IN ('approved', 'issued')
                """,
                (inst["employee_id"],),
            )
        else:
            inst["active_equipment_loans"] = []
    return {"items": instances}


@router.post("/api/v1/lifecycle/instances", status_code=201)
async def start_lifecycle(
    payload: LifecycleStart,
    actor: Actor = Depends(require_roles("hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    tpl = await db.fetch_one("SELECT * FROM lifecycle_templates WHERE id = ? AND org_id = ?", (payload.template_id, actor.org_id))
    if not tpl:
        raise HTTPException(status_code=404, detail="Lifecycle template not found")
    emp = await db.fetch_one("SELECT * FROM employees WHERE id = ? AND org_id = ?", (payload.employee_id, actor.org_id))
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")

    inst_id = new_id("life")
    anchor = dt.date.fromisoformat(payload.anchor_date)
    steps = json.loads(tpl["steps_json"])
    stmts = [
        db.prepare(
            "INSERT INTO lifecycle_instances (id, org_id, employee_id, template_id, kind, anchor_date, status) VALUES (?, ?, ?, ?, ?, ?, 'active')",
            (inst_id, actor.org_id, payload.employee_id, tpl["id"], tpl["kind"], payload.anchor_date),
        )
    ]
    for step in steps:
        due = (anchor + dt.timedelta(days=int(step["offset_days"]))).isoformat()
        assignee = emp["manager_id"] if step.get("role") == "manager" else None
        if not assignee and step.get("role") in {"hr", "office_services"}:
            role_emp = await db.fetch_one(
                "SELECT a.employee_id FROM role_assignments ra JOIN accounts a ON a.id = ra.account_id WHERE ra.org_id = ? AND ra.role = ? LIMIT 1",
                (actor.org_id, step["role"]),
            )
            assignee = role_emp["employee_id"] if role_emp else None
        stmts.append(
            db.prepare(
                "INSERT INTO lifecycle_tasks (id, instance_id, category, title, assignee_employee_id, due_date, completed_at) VALUES (?, ?, ?, ?, ?, ?, NULL)",
                (new_id("lt"), inst_id, step["category"], step["title"], assignee, due),
            )
        )
    await db.batch(stmts)
    return {"id": inst_id, "kind": tpl["kind"], "task_count": len(steps)}


@router.post("/api/v1/lifecycle/tasks/{task_id}/complete")
async def complete_lifecycle_task(task_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    now_iso = now_utc_iso()
    res = await db.execute("UPDATE lifecycle_tasks SET completed_at = ? WHERE id = ? AND completed_at IS NULL", (now_iso, task_id))
    if res == 0:
        raise HTTPException(status_code=404, detail="Lifecycle task not found or already completed")
    return {"id": task_id, "completed_at": now_iso}


# ---- Policies & Acknowledgements ----
@router.get("/api/v1/policies")
async def list_policies(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    policies = await db.fetch_all("SELECT * FROM policies WHERE org_id = ?", (actor.org_id,))
    for p in policies:
        versions = await db.fetch_all(
            "SELECT * FROM policy_versions WHERE policy_id = ? ORDER BY published_at DESC",
            (p["id"],),
        )
        for v in versions:
            ack = await db.fetch_one(
                "SELECT acknowledged_at FROM policy_acknowledgements WHERE policy_version_id = ? AND employee_id = ?",
                (v["id"], actor.employee_id),
            )
            v["acknowledged_by_me"] = bool(ack)
            v["acknowledged_at"] = ack["acknowledged_at"] if ack else None
        p["versions"] = versions
    return {"items": policies}


@router.post("/api/v1/policies/{policy_id}/versions", status_code=201)
async def publish_policy_version(
    policy_id: str,
    payload: PolicyVersionCreate,
    actor: Actor = Depends(require_roles("hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    pol = await db.fetch_one("SELECT id FROM policies WHERE id = ? AND org_id = ?", (policy_id, actor.org_id))
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")
    pv_id = new_id("pv")
    await db.execute(
        "INSERT INTO policy_versions (id, policy_id, version_label, summary, attachment_id, published_at) VALUES (?, ?, ?, ?, ?, ?)",
        (pv_id, policy_id, payload.version_label, payload.summary, payload.attachment_id, now_utc_iso()),
    )
    return {"id": pv_id}


@router.post("/api/v1/policies/versions/{version_id}/acknowledge")
async def acknowledge_policy_version(
    version_id: str,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    now_iso = now_utc_iso()
    await db.execute(
        "INSERT OR IGNORE INTO policy_acknowledgements (id, policy_version_id, employee_id, acknowledged_at) VALUES (?, ?, ?, ?)",
        (new_id("pack"), version_id, actor.employee_id, now_iso),
    )
    return {"policy_version_id": version_id, "acknowledged": True}


@router.get("/api/v1/policies/versions/{version_id}/acknowledgements")
async def policy_acknowledgement_matrix(
    version_id: str,
    actor: Actor = Depends(require_roles("hr", "org_admin")),
    db: D1Client = Depends(get_db),
):
    rows = await db.fetch_all(
        """
        SELECT e.id AS employee_id, e.full_name, e.email, pa.acknowledged_at
        FROM employees e
        LEFT JOIN policy_acknowledgements pa ON pa.employee_id = e.id AND pa.policy_version_id = ?
        WHERE e.org_id = ? AND e.status = 'active'
        ORDER BY e.employee_code
        """,
        (version_id, actor.org_id),
    )
    return {"items": rows}
