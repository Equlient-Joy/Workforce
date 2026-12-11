from __future__ import annotations

import csv
import io
import json
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt, build_notification_stmt
from workforce_api.db import D1Client, calc_bonus_paise, new_id, now_utc_iso, paise_to_str, str_to_paise
from workforce_api.security import Actor, get_current_actor, get_db, require_roles

router = APIRouter(tags=["payroll_performance"])


class PayRunPrepare(BaseModel):
    period_month: str


class AdjustmentCreate(BaseModel):
    kind: str
    description: str
    amount_inr: str
    source_ref_type: str | None = None
    source_ref_id: str | None = None
    resolved: bool = True


class ReviewSubmit(BaseModel):
    cycle_id: str
    employee_id: str
    goals: list[str]
    outcomes_text: str
    manager_feedback: str
    evidence_task_ids: list[str]
    rating: str


class BonusOverride(BaseModel):
    proposed_inr: str
    override_reason: str


class CycleUpdate(BaseModel):
    budget_inr: str | None = None
    target_rate_bps: int | None = None


class SalaryRecordUpsert(BaseModel):
    employee_id: str
    effective_from: str
    monthly_base_inr: str


def _format_statement(st: dict) -> dict:
    return {
        **st,
        "base_inr": paise_to_str(int(st["base_paise"])),
        "additions_inr": paise_to_str(int(st["additions_paise"])),
        "deductions_inr": paise_to_str(int(st["deductions_paise"])),
        "bonus_inr": paise_to_str(int(st["bonus_paise"])),
        "net_inr": paise_to_str(int(st["net_paise"])),
        "prev_net_inr": paise_to_str(int(st["prev_net_paise"])) if st["prev_net_paise"] is not None else None,
    }


@router.get("/api/v1/payroll/runs")
async def list_pay_runs(actor: Actor = Depends(require_roles("finance")), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT pr.*, prep_e.full_name AS prepared_by_name, fin_e.full_name AS finalized_by_name
        FROM pay_runs pr
        LEFT JOIN accounts pa ON pa.id = pr.prepared_by_account_id
        LEFT JOIN employees prep_e ON prep_e.id = pa.employee_id
        LEFT JOIN accounts fa ON fa.id = pr.finalized_by_account_id
        LEFT JOIN employees fin_e ON fin_e.id = fa.employee_id
        WHERE pr.org_id = ?
        ORDER BY pr.period_month DESC
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.post("/api/v1/payroll/runs", status_code=201)
async def prepare_pay_run(
    payload: PayRunPrepare,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    existing = await db.fetch_one(
        "SELECT * FROM pay_runs WHERE org_id = ? AND period_month = ?",
        (actor.org_id, payload.period_month),
    )
    if existing:
        if existing["status"] == "finalized":
            raise HTTPException(status_code=409, detail="Pay run is already finalized")
        return {"id": existing["id"], "period_month": payload.period_month, "status": existing["status"]}

    run_id = new_id("run")
    opening_date = f"{payload.period_month}-01"
    emps = await db.fetch_all("SELECT id FROM employees WHERE org_id = ? AND status = 'active'", (actor.org_id,))
    stmts = [
        db.prepare(
            "INSERT INTO pay_runs (id, org_id, period_month, status, prepared_by_account_id, version) VALUES (?, ?, ?, 'draft', ?, 1)",
            (run_id, actor.org_id, payload.period_month, actor.account_id),
        )
    ]
    for emp in emps:
        sal = await db.fetch_one(
            """
            SELECT monthly_base_paise FROM salary_records
            WHERE org_id = ? AND employee_id = ? AND effective_from <= ?
            ORDER BY effective_from DESC LIMIT 1
            """,
            (actor.org_id, emp["id"], opening_date),
        )
        if not sal:
            continue
        base = int(sal["monthly_base_paise"])
        prev = await db.fetch_one(
            """
            SELECT ps.net_paise FROM pay_statements ps
            JOIN pay_runs pr ON pr.id = ps.pay_run_id
            WHERE pr.org_id = ? AND pr.period_month < ? AND ps.employee_id = ?
            ORDER BY pr.period_month DESC LIMIT 1
            """,
            (actor.org_id, payload.period_month, emp["id"]),
        )
        prev_net = int(prev["net_paise"]) if prev else None
        stmts.append(
            db.prepare(
                """
                INSERT INTO pay_statements (id, pay_run_id, employee_id, base_paise, additions_paise, deductions_paise, bonus_paise, net_paise, prev_net_paise, change_reason)
                VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?, ?)
                """,
                (new_id("st"), run_id, emp["id"], base, base, prev_net, "Base salary snapshot at period open"),
            )
        )
    await db.batch(stmts)
    return {"id": run_id, "period_month": payload.period_month, "status": "draft"}


@router.get("/api/v1/payroll/runs/{run_id}")
async def get_pay_run(run_id: str, actor: Actor = Depends(require_roles("finance")), db: D1Client = Depends(get_db)):
    run = await db.fetch_one("SELECT * FROM pay_runs WHERE id = ? AND org_id = ?", (run_id, actor.org_id))
    if not run:
        raise HTTPException(status_code=404, detail="Pay run not found")
    statements = await db.fetch_all(
        """
        SELECT ps.*, e.full_name AS employee_name, e.employee_code, t.name AS team_name
        FROM pay_statements ps
        JOIN employees e ON e.id = ps.employee_id
        JOIN teams t ON t.id = e.team_id
        WHERE ps.pay_run_id = ?
        ORDER BY e.employee_code
        """,
        (run_id,),
    )
    lines = await db.fetch_all(
        """
        SELECT pal.*, ps.employee_id
        FROM pay_adjustment_lines pal
        JOIN pay_statements ps ON ps.id = pal.statement_id
        WHERE ps.pay_run_id = ?
        """,
        (run_id,),
    )
    pending_att = await db.fetch_all(
        """
        SELECT r.id AS request_id, r.subject, r.status, ad.employee_id, ad.local_date
        FROM attendance_corrections ac
        JOIN requests r ON r.id = ac.request_id
        JOIN attendance_days ad ON ad.id = ac.attendance_day_id
        WHERE r.org_id = ? AND r.status = 'pending' AND ad.local_date LIKE ?
        """,
        (actor.org_id, f"{run['period_month']}-%"),
    )
    unresolved_lines = [l for l in lines if int(l["resolved"]) == 0]
    return {
        "run": run,
        "statements": [_format_statement(s) for s in statements],
        "adjustment_lines": [{**l, "amount_inr": paise_to_str(int(l["amount_paise"]))} for l in lines],
        "pending_attendance_corrections": pending_att,
        "unresolved_count": len(unresolved_lines) + len(pending_att),
    }


@router.post("/api/v1/payroll/statements/{statement_id}/adjustments", status_code=201)
async def add_adjustment(
    statement_id: str,
    payload: AdjustmentCreate,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    st = await db.fetch_one(
        """
        SELECT ps.*, pr.id AS run_id, pr.status AS run_status, pr.version AS run_version, pr.org_id
        FROM pay_statements ps
        JOIN pay_runs pr ON pr.id = ps.pay_run_id
        WHERE ps.id = ? AND pr.org_id = ?
        """,
        (statement_id, actor.org_id),
    )
    if not st:
        raise HTTPException(status_code=404, detail="Statement not found")
    if st["run_status"] == "finalized":
        raise HTTPException(status_code=409, detail="Cannot adjust a finalized pay run; apply correction in an open run")

    amt = str_to_paise(payload.amount_inr)
    adj_id = new_id("adj")
    add_delta = amt if (amt > 0 and payload.kind != "bonus") else 0
    ded_delta = abs(amt) if amt < 0 else 0
    bonus_delta = amt if payload.kind == "bonus" else 0
    old_run_ver = int(st["run_version"])
    new_run_ver = old_run_ver + 1
    gate_sql = "EXISTS (SELECT 1 FROM pay_runs WHERE id = ? AND org_id = ? AND status != 'finalized' AND version = ?)"
    gate_params = (st["run_id"], actor.org_id, new_run_ver)

    res = await db.batch([
        db.prepare(
            "UPDATE pay_runs SET version = version + 1 WHERE id = ? AND org_id = ? AND status != 'finalized' AND version = ?",
            (st["run_id"], actor.org_id, old_run_ver),
        ),
        db.prepare(
            f"""
            INSERT INTO pay_adjustment_lines (id, statement_id, kind, description, amount_paise, source_ref_type, source_ref_id, resolved)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?
            WHERE {gate_sql}
            """,
            (adj_id, statement_id, payload.kind, payload.description, amt, payload.source_ref_type, payload.source_ref_id, 1 if payload.resolved else 0, *gate_params),
        ),
        db.prepare(
            f"""
            UPDATE pay_statements
            SET additions_paise = additions_paise + ?,
                deductions_paise = deductions_paise + ?,
                bonus_paise = bonus_paise + ?,
                net_paise = net_paise + ?,
                change_reason = ?
            WHERE id = ? AND {gate_sql}
            """,
            (add_delta, ded_delta, bonus_delta, amt, payload.description, statement_id, *gate_params),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="pay_statement",
            object_id=statement_id,
            action="add_adjustment",
            changed_fields=[payload.kind, "net_paise"],
            where_sql=gate_sql,
            where_params=gate_params,
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Pay run changed concurrently or is already finalized")
    return {"id": adj_id, "amount_paise": amt, "amount_inr": paise_to_str(amt)}


@router.post("/api/v1/payroll/adjustments/{adj_id}/resolve")
async def resolve_adjustment(
    adj_id: str,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    row = await db.fetch_one(
        """
        SELECT pal.id, pr.id AS run_id, pr.status AS run_status, pr.version AS run_version
        FROM pay_adjustment_lines pal
        JOIN pay_statements ps ON ps.id = pal.statement_id
        JOIN pay_runs pr ON pr.id = ps.pay_run_id
        WHERE pal.id = ? AND pr.org_id = ?
        """,
        (adj_id, actor.org_id),
    )
    if not row:
        raise HTTPException(status_code=404, detail="Adjustment line not found")
    if row["run_status"] == "finalized":
        raise HTTPException(status_code=409, detail="Pay run already finalized")
    old_ver = int(row["run_version"])
    new_ver = old_ver + 1
    gate_sql = "EXISTS (SELECT 1 FROM pay_runs WHERE id = ? AND org_id = ? AND status != 'finalized' AND version = ?)"
    res = await db.batch([
        db.prepare(
            "UPDATE pay_runs SET version = version + 1 WHERE id = ? AND org_id = ? AND status != 'finalized' AND version = ?",
            (row["run_id"], actor.org_id, old_ver),
        ),
        db.prepare(
            f"UPDATE pay_adjustment_lines SET resolved = 1 WHERE id = ? AND {gate_sql}",
            (adj_id, row["run_id"], actor.org_id, new_ver),
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Pay run changed concurrently or is already finalized")
    return {"id": adj_id, "resolved": True}


@router.post("/api/v1/payroll/runs/{run_id}/finalize")
async def finalize_pay_run(
    run_id: str,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    run = await db.fetch_one("SELECT * FROM pay_runs WHERE id = ? AND org_id = ?", (run_id, actor.org_id))
    if not run:
        raise HTTPException(status_code=404, detail="Pay run not found")
    if run["status"] == "finalized":
        raise HTTPException(status_code=409, detail="Pay run already finalized")
    if run["prepared_by_account_id"] == actor.account_id:
        raise HTTPException(status_code=403, detail="A different finance reviewer must finalize a prepared pay run")

    unresolved = await db.fetch_one(
        """
        SELECT COUNT(*) AS cnt
        FROM pay_adjustment_lines pal
        JOIN pay_statements ps ON ps.id = pal.statement_id
        WHERE ps.pay_run_id = ? AND pal.resolved = 0
        """,
        (run_id,),
    )
    pending_att = await db.fetch_one(
        """
        SELECT COUNT(*) AS cnt
        FROM attendance_corrections ac
        JOIN requests r ON r.id = ac.request_id
        JOIN attendance_days ad ON ad.id = ac.attendance_day_id
        WHERE r.org_id = ? AND r.status = 'pending' AND ad.local_date LIKE ?
        """,
        (actor.org_id, f"{run['period_month']}-%"),
    )
    if (unresolved and int(unresolved["cnt"]) > 0) or (pending_att and int(pending_att["cnt"]) > 0):
        raise HTTPException(status_code=409, detail="Resolve all pending exceptions and adjustment lines before finalizing")

    now_iso = now_utc_iso()
    old_ver = int(run["version"])
    new_ver = old_ver + 1
    month_like = f"{run['period_month']}-%"
    gate_sql = "EXISTS (SELECT 1 FROM pay_runs WHERE id = ? AND org_id = ? AND status = 'finalized' AND version = ? AND finalized_at = ?)"
    gate_params = (run_id, actor.org_id, new_ver, now_iso)

    res = await db.batch([
        db.prepare(
            """
            UPDATE pay_runs
            SET status = 'finalized', finalized_by_account_id = ?, finalized_at = ?, version = version + 1
            WHERE id = ? AND org_id = ? AND status != 'finalized' AND version = ?
              AND prepared_by_account_id != ?
              AND NOT EXISTS (
                SELECT 1 FROM pay_adjustment_lines pal
                JOIN pay_statements ps ON ps.id = pal.statement_id
                WHERE ps.pay_run_id = ? AND pal.resolved = 0
              )
              AND NOT EXISTS (
                SELECT 1 FROM attendance_corrections ac
                JOIN requests r ON r.id = ac.request_id
                JOIN attendance_days ad ON ad.id = ac.attendance_day_id
                WHERE r.org_id = ? AND r.status = 'pending' AND ad.local_date LIKE ?
              )
            """,
            (actor.account_id, now_iso, run_id, actor.org_id, old_ver, actor.account_id, run_id, actor.org_id, month_like),
        ),
        db.prepare(
            f"""
            UPDATE pay_statements
            SET approver_name = ?, approved_at = ?
            WHERE pay_run_id = ? AND {gate_sql}
            """,
            (actor.full_name, now_iso, run_id, *gate_params),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="pay_run",
            object_id=run_id,
            action="finalize",
            changed_fields=["status", "finalized_by_account_id"],
            where_sql=gate_sql,
            where_params=gate_params,
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=409, detail="Pay run changed concurrently or has unresolved exceptions")
    return {"id": run_id, "status": "finalized", "finalized_by": actor.full_name, "finalized_at": now_iso}


@router.get("/api/v1/payroll/runs/{run_id}/export.csv")
async def export_pay_run_csv(
    run_id: str,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    run = await db.fetch_one("SELECT * FROM pay_runs WHERE id = ? AND org_id = ?", (run_id, actor.org_id))
    if not run:
        raise HTTPException(status_code=404, detail="Pay run not found")
    rows = await db.fetch_all(
        """
        SELECT e.employee_code, e.full_name, ps.base_paise, ps.additions_paise, ps.deductions_paise, ps.bonus_paise, ps.net_paise, ps.change_reason, ps.approver_name
        FROM pay_statements ps
        JOIN employees e ON e.id = ps.employee_id
        WHERE ps.pay_run_id = ?
        ORDER BY e.employee_code
        """,
        (run_id,),
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["period_month", "employee_code", "full_name", "base_inr", "additions_inr", "deductions_inr", "bonus_inr", "net_inr", "change_reason", "approver_name"])
    for r in rows:
        writer.writerow([
            run["period_month"],
            r["employee_code"],
            r["full_name"],
            paise_to_str(int(r["base_paise"])),
            paise_to_str(int(r["additions_paise"])),
            paise_to_str(int(r["deductions_paise"])),
            paise_to_str(int(r["bonus_paise"])),
            paise_to_str(int(r["net_paise"])),
            r["change_reason"],
            r["approver_name"] or "",
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="workforce-payrun-{run["period_month"]}.csv"'},
    )


@router.get("/api/v1/payroll/my-statements")
async def my_statements(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT ps.*, pr.period_month, pr.status AS run_status, e.full_name AS employee_name, e.employee_code
        FROM pay_statements ps
        JOIN pay_runs pr ON pr.id = ps.pay_run_id
        JOIN employees e ON e.id = ps.employee_id
        WHERE pr.org_id = ? AND ps.employee_id = ? AND pr.status = 'finalized'
        ORDER BY pr.period_month DESC
        """,
        (actor.org_id, actor.employee_id),
    )
    return {"items": [_format_statement(r) for r in rows]}


@router.get("/api/v1/payroll/statements/{statement_id}")
async def get_statement(statement_id: str, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    st = await db.fetch_one(
        """
        SELECT ps.*, pr.period_month, pr.status AS run_status, pr.org_id, e.full_name AS employee_name, e.employee_code, e.title
        FROM pay_statements ps
        JOIN pay_runs pr ON pr.id = ps.pay_run_id
        JOIN employees e ON e.id = ps.employee_id
        WHERE ps.id = ? AND pr.org_id = ?
        """,
        (statement_id, actor.org_id),
    )
    if not st:
        raise HTTPException(status_code=404, detail="Statement not found")
    is_fin = "finance" in actor.roles
    if not is_fin and (st["employee_id"] != actor.employee_id or st["run_status"] != "finalized"):
        raise HTTPException(status_code=403, detail="Not authorized to view this salary statement")
    lines = await db.fetch_all("SELECT * FROM pay_adjustment_lines WHERE statement_id = ?", (statement_id,))
    return {
        "statement": _format_statement(st),
        "adjustment_lines": [{**l, "amount_inr": paise_to_str(int(l["amount_paise"]))} for l in lines],
    }


@router.get("/api/v1/reviews")
async def list_reviews(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    where = ["pr.org_id = ?"]
    params: list[object] = [actor.org_id]
    if not actor.roles.intersection({"hr", "finance", "org_admin", "manager"}):
        where.append("pr.employee_id = ? AND pr.status = 'published'")
        params.append(actor.employee_id)
    rows = await db.fetch_all(
        f"""
        SELECT pr.*, emp.full_name AS employee_name, rev.full_name AS reviewer_name, bc.name AS cycle_name
        FROM performance_reviews pr
        JOIN employees emp ON emp.id = pr.employee_id
        JOIN employees rev ON rev.id = pr.reviewer_employee_id
        JOIN bonus_cycles bc ON bc.id = pr.cycle_id
        WHERE {' AND '.join(where)}
        ORDER BY pr.employee_id
        """,
        params,
    )
    return {"items": rows}


@router.post("/api/v1/reviews", status_code=201)
async def submit_review(
    payload: ReviewSubmit,
    actor: Actor = Depends(require_roles("manager", "hr")),
    db: D1Client = Depends(get_db),
):
    if payload.rating not in {"below", "meets", "exceeds"}:
        raise HTTPException(status_code=422, detail="Invalid rating")
    cycle = await db.fetch_one("SELECT id FROM bonus_cycles WHERE id = ? AND org_id = ?", (payload.cycle_id, actor.org_id))
    if not cycle:
        raise HTTPException(status_code=404, detail="Bonus cycle not found")
    emp = await db.fetch_one("SELECT id FROM employees WHERE id = ? AND org_id = ?", (payload.employee_id, actor.org_id))
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    existing = await db.fetch_one(
        "SELECT * FROM performance_reviews WHERE cycle_id = ? AND employee_id = ? AND org_id = ?",
        (payload.cycle_id, payload.employee_id, actor.org_id),
    )
    if existing and existing["status"] == "published":
        raise HTTPException(status_code=409, detail="Published review cannot be edited")

    if existing:
        rev_id = existing["id"]
        await db.execute(
            """
            UPDATE performance_reviews
            SET goals_json = ?, outcomes_text = ?, manager_feedback = ?, evidence_task_ids_json = ?, rating = ?, status = 'submitted'
            WHERE id = ?
            """,
            (json.dumps(payload.goals), payload.outcomes_text, payload.manager_feedback, json.dumps(payload.evidence_task_ids), payload.rating, rev_id),
        )
    else:
        rev_id = new_id("rev")
        await db.execute(
            """
            INSERT INTO performance_reviews (id, org_id, cycle_id, employee_id, reviewer_employee_id, goals_json, outcomes_text, manager_feedback, evidence_task_ids_json, rating, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')
            """,
            (rev_id, actor.org_id, payload.cycle_id, payload.employee_id, actor.employee_id, json.dumps(payload.goals), payload.outcomes_text, payload.manager_feedback, json.dumps(payload.evidence_task_ids), payload.rating),
        )
    return {"id": rev_id, "status": "submitted"}


@router.post("/api/v1/reviews/{review_id}/publish")
async def publish_review(
    review_id: str,
    actor: Actor = Depends(require_roles("hr")),
    db: D1Client = Depends(get_db),
):
    rev = await db.fetch_one(
        """
        SELECT pr.*, bc.period_month, bc.target_rate_bps, bc.multipliers_json, emp.full_name AS employee_name
        FROM performance_reviews pr
        JOIN bonus_cycles bc ON bc.id = pr.cycle_id
        JOIN employees emp ON emp.id = pr.employee_id
        WHERE pr.id = ? AND pr.org_id = ?
        """,
        (review_id, actor.org_id),
    )
    if not rev:
        raise HTTPException(status_code=404, detail="Review not found")
    if rev["status"] == "published":
        raise HTTPException(status_code=409, detail="Review already published")
    if not rev["rating"]:
        raise HTTPException(status_code=422, detail="Rating is required before publishing")

    opening_date = f"{rev['period_month']}-01"
    sal = await db.fetch_one(
        "SELECT monthly_base_paise FROM salary_records WHERE org_id = ? AND employee_id = ? AND effective_from <= ? ORDER BY effective_from DESC LIMIT 1",
        (actor.org_id, rev["employee_id"], opening_date),
    )
    base_paise = int(sal["monthly_base_paise"]) if sal else 0
    mults = json.loads(rev["multipliers_json"])
    mult = Decimal(str(mults.get(rev["rating"], 0)))
    computed = calc_bonus_paise(base_paise, int(rev["target_rate_bps"]), mult)

    now_iso = now_utc_iso()
    req_id = new_id("req")
    emp_acc = await db.fetch_one("SELECT id FROM accounts WHERE employee_id = ?", (rev["employee_id"],))

    stmts = [
        db.prepare(
            "UPDATE performance_reviews SET status = 'published', published_by_account_id = ?, published_at = ? WHERE id = ? AND status != 'published'",
            (actor.account_id, now_iso, review_id),
        ),
        db.prepare(
            """
            INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, created_at)
            VALUES (?, ?, 'bonus_proposal', ?, ?, 'finance', NULL, 'pending', 1, ?)
            """,
            (req_id, actor.org_id, f"Bonus proposal — {rev['employee_name']}", rev["reviewer_employee_id"], now_iso),
        ),
        db.prepare(
            """
            INSERT INTO bonus_proposals (request_id, cycle_id, review_id, employee_id, base_snapshot_paise, computed_paise, proposed_paise, override_reason)
            VALUES (?, ?, ?, ?, ?, ?, ?, '')
            """,
            (req_id, rev["cycle_id"], review_id, rev["employee_id"], base_paise, computed, computed),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="performance_review",
            object_id=review_id,
            action="publish",
            changed_fields=["status", "bonus_proposal"],
        ),
    ]
    if emp_acc:
        stmts.append(
            build_notification_stmt(
                db,
                org_id=actor.org_id,
                recipient_account_id=emp_acc["id"],
                kind="review_published",
                title="Your performance review has been published by HR",
                link_path="/people?tab=reviews",
            )
        )
    await db.batch(stmts)
    return {
        "review_id": review_id,
        "status": "published",
        "bonus_request_id": req_id,
        "computed_paise": computed,
        "computed_inr": paise_to_str(computed),
    }


@router.get("/api/v1/bonuses/cycles")
async def list_bonus_cycles(actor: Actor = Depends(require_roles("finance", "hr", "org_admin")), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all("SELECT * FROM bonus_cycles WHERE org_id = ?", (actor.org_id,))
    return {"items": [{**r, "budget_inr": paise_to_str(int(r["budget_paise"]))} for r in rows]}


@router.patch("/api/v1/bonuses/cycles/{cycle_id}")
async def update_bonus_cycle(
    cycle_id: str,
    payload: CycleUpdate,
    actor: Actor = Depends(require_roles("finance", "org_admin")),
    db: D1Client = Depends(get_db),
):
    updates = {}
    if payload.budget_inr is not None:
        updates["budget_paise"] = str_to_paise(payload.budget_inr)
    if payload.target_rate_bps is not None:
        updates["target_rate_bps"] = payload.target_rate_bps
    if not updates:
        return {"id": cycle_id}
    set_clauses = [f"{k} = ?" for k in updates]
    await db.execute(f"UPDATE bonus_cycles SET {', '.join(set_clauses)} WHERE id = ? AND org_id = ?", (*updates.values(), cycle_id, actor.org_id))
    return {"id": cycle_id, **updates}


@router.get("/api/v1/bonuses/proposals")
async def list_bonus_proposals(actor: Actor = Depends(require_roles("finance", "hr")), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT bp.*, r.status AS request_status, r.version AS request_version,
               e.full_name AS employee_name, pr.rating, pr.status AS review_status,
               bc.budget_paise, bc.target_rate_bps
        FROM bonus_proposals bp
        JOIN requests r ON r.id = bp.request_id
        JOIN employees e ON e.id = bp.employee_id
        JOIN performance_reviews pr ON pr.id = bp.review_id
        JOIN bonus_cycles bc ON bc.id = bp.cycle_id
        WHERE r.org_id = ?
        ORDER BY e.employee_code
        """,
        (actor.org_id,),
    )
    out = []
    for r in rows:
        out.append({
            **r,
            "base_snapshot_inr": paise_to_str(int(r["base_snapshot_paise"])),
            "computed_inr": paise_to_str(int(r["computed_paise"])) if r["computed_paise"] is not None else None,
            "proposed_inr": paise_to_str(int(r["proposed_paise"])) if r["proposed_paise"] is not None else None,
            "budget_inr": paise_to_str(int(r["budget_paise"])),
        })
    return {"items": out}


@router.patch("/api/v1/bonuses/proposals/{request_id}")
async def override_bonus_proposal(
    request_id: str,
    payload: BonusOverride,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    if not payload.override_reason.strip():
        raise HTTPException(status_code=422, detail="override_reason is required when overriding a bonus proposal")
    new_paise = str_to_paise(payload.proposed_inr)
    if new_paise < 0:
        raise HTTPException(status_code=422, detail="Bonus cannot be negative")
    res = await db.batch([
        db.prepare(
            "UPDATE bonus_proposals SET proposed_paise = ?, override_reason = ? WHERE request_id = ?",
            (new_paise, payload.override_reason.strip(), request_id),
        ),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="bonus_proposal",
            object_id=request_id,
            action="override",
            changed_fields=["proposed_paise", "override_reason"],
        ),
    ])
    if res[0]["changes"] == 0:
        raise HTTPException(status_code=404, detail="Bonus proposal not found")
    return {"request_id": request_id, "proposed_paise": new_paise, "proposed_inr": paise_to_str(new_paise)}


@router.get("/api/v1/payroll/salaries")
async def list_salary_records(actor: Actor = Depends(require_roles("finance")), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT sr.*, e.employee_code, e.full_name, e.status AS employee_status, t.name AS team_name
        FROM salary_records sr
        JOIN employees e ON e.id = sr.employee_id
        JOIN teams t ON t.id = e.team_id
        WHERE sr.org_id = ?
        ORDER BY e.employee_code, sr.effective_from DESC
        """,
        (actor.org_id,),
    )
    return {"items": [{**r, "monthly_base_inr": paise_to_str(int(r["monthly_base_paise"]))} for r in rows]}


@router.post("/api/v1/payroll/salaries", status_code=201)
async def upsert_salary_record(
    payload: SalaryRecordUpsert,
    actor: Actor = Depends(require_roles("finance")),
    db: D1Client = Depends(get_db),
):
    emp = await db.fetch_one("SELECT id FROM employees WHERE id = ? AND org_id = ?", (payload.employee_id, actor.org_id))
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    base_paise = str_to_paise(payload.monthly_base_inr)
    if base_paise <= 0:
        raise HTTPException(status_code=422, detail="Monthly base salary must be positive")
    existing = await db.fetch_one(
        "SELECT id FROM salary_records WHERE org_id = ? AND employee_id = ? AND effective_from = ?",
        (actor.org_id, payload.employee_id, payload.effective_from),
    )
    if existing:
        sal_id = existing["id"]
        stmt = db.prepare(
            "UPDATE salary_records SET monthly_base_paise = ? WHERE id = ? AND org_id = ?",
            (base_paise, sal_id, actor.org_id),
        )
        action = "update"
    else:
        sal_id = new_id("sal")
        stmt = db.prepare(
            "INSERT INTO salary_records (id, org_id, employee_id, effective_from, monthly_base_paise) VALUES (?, ?, ?, ?, ?)",
            (sal_id, actor.org_id, payload.employee_id, payload.effective_from, base_paise),
        )
        action = "create"
    await db.batch([
        stmt,
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="salary_record",
            object_id=sal_id,
            action=action,
            changed_fields=["employee_id", "effective_from", "monthly_base_paise"],
        ),
    ])
    return {
        "id": sal_id,
        "employee_id": payload.employee_id,
        "effective_from": payload.effective_from,
        "monthly_base_paise": base_paise,
        "monthly_base_inr": paise_to_str(base_paise),
    }
