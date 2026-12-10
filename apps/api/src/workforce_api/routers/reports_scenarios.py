from __future__ import annotations

import datetime as dt
import json
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from workforce_api.db import D1Client, calc_bonus_paise, now_ist_date, paise_to_str, str_to_paise
from workforce_api.security import Actor, get_current_actor, get_db

router = APIRouter(tags=["reports_scenarios"])


class StaffingScenarioRequest(BaseModel):
    team_id: str
    employee_id: str
    proposed_leave_start: str
    proposed_leave_end: str
    reassigned_task_id: str | None = None
    new_task_owner_id: str | None = None
    new_due_date: str | None = None


class BonusPoolScenarioRequest(BaseModel):
    cycle_id: str
    proposed_budget_inr: str
    target_rate_bps: int | None = None


@router.get("/api/v1/reports/{kind}")
async def get_report(
    kind: str,
    period_month: str = "2026-12",
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    today = now_ist_date()
    if kind == "coverage-gaps":
        teams = await db.fetch_all("SELECT id, name, min_staff_per_day FROM teams WHERE org_id = ?", (actor.org_id,))
        shifts = await db.fetch_all(
            "SELECT team_id, local_date, employee_id FROM shifts WHERE org_id = ? AND local_date >= ? ORDER BY local_date",
            (actor.org_id, today),
        )
        leaves = await db.fetch_all(
            """
            SELECT lr.employee_id, lr.start_date, lr.end_date
            FROM leave_requests lr JOIN requests r ON r.id = lr.request_id
            WHERE r.org_id = ? AND r.status = 'approved' AND lr.end_date >= ?
            """,
            (actor.org_id, today),
        )
        rows = []
        for t in teams:
            dates = sorted({s["local_date"] for s in shifts if s["team_id"] == t["id"]})
            for d in dates:
                scheduled = {s["employee_id"] for s in shifts if s["team_id"] == t["id"] and s["local_date"] == d}
                on_leave = {l["employee_id"] for l in leaves if l["start_date"] <= d <= l["end_date"]}
                available = len(scheduled - on_leave)
                gap = max(0, int(t["min_staff_per_day"]) - available)
                rows.append({
                    "team_id": t["id"],
                    "team_name": t["name"],
                    "local_date": d,
                    "scheduled": len(scheduled),
                    "available": available,
                    "min_required": int(t["min_staff_per_day"]),
                    "gap": gap,
                    "link_path": f"/work?date={d}&team={t['id']}",
                })
        return {"kind": kind, "period": f"from {today}", "rows": rows, "summary": {"gap_days": sum(1 for r in rows if r["gap"] > 0)}}

    if kind == "work-at-risk":
        tasks = await db.fetch_all(
            """
            SELECT t.id, t.title, t.owner_id, e.full_name AS owner_name, t.due_date, t.priority, t.status
            FROM tasks t
            LEFT JOIN employees e ON e.id = t.owner_id
            WHERE t.org_id = ? AND t.status != 'done'
            ORDER BY t.due_date ASC
            """,
            (actor.org_id,),
        )
        leaves = await db.fetch_all(
            """
            SELECT lr.employee_id, lr.start_date, lr.end_date
            FROM leave_requests lr JOIN requests r ON r.id = lr.request_id
            WHERE r.org_id = ? AND r.status = 'approved'
            """,
            (actor.org_id,),
        )
        rows = []
        for t in tasks:
            reason = None
            if not t["owner_id"]:
                reason = "Unassigned"
            elif t["due_date"] < today:
                reason = "Overdue"
            elif any(l["employee_id"] == t["owner_id"] and l["start_date"] <= t["due_date"] <= l["end_date"] for l in leaves):
                reason = "Owner on leave on due date"
            if reason:
                rows.append({**t, "risk_reason": reason, "link_path": f"/work?task={t['id']}"})
        return {"kind": kind, "period": f"as of {today}", "rows": rows, "summary": {"at_risk_count": len(rows)}}

    if kind == "ageing-approvals":
        rows = await db.fetch_all(
            """
            SELECT r.id AS request_id, r.kind, r.subject, r.status, r.created_at, req.full_name AS requester_name, r.current_approver_role
            FROM requests r
            JOIN employees req ON req.id = r.requester_employee_id
            WHERE r.org_id = ? AND r.status IN ('pending', 'awaiting_manager')
            ORDER BY r.created_at ASC
            """,
            (actor.org_id,),
        )
        for r in rows:
            r["link_path"] = f"/requests?id={r['request_id']}"
        return {"kind": kind, "period": f"as of {today}", "rows": rows, "summary": {"open_approvals": len(rows)}}

    if kind == "attendance-exceptions":
        rows = await db.fetch_all(
            """
            SELECT ad.id, ad.employee_id, e.full_name AS employee_name, ad.local_date, ad.status, ad.clock_in_utc, ad.clock_out_utc
            FROM attendance_days ad
            JOIN employees e ON e.id = ad.employee_id
            WHERE ad.org_id = ? AND (ad.status = 'missing' OR (ad.local_date < ? AND ad.clock_out_utc IS NULL))
            ORDER BY ad.local_date DESC
            """,
            (actor.org_id, today),
        )
        for r in rows:
            r["link_path"] = f"/people?emp={r['employee_id']}"
        return {"kind": kind, "period": period_month, "rows": rows, "summary": {"exception_count": len(rows)}}

    if kind == "payroll-changes":
        if "finance" not in actor.roles:
            raise HTTPException(status_code=403, detail="Finance role required")
        rows = await db.fetch_all(
            """
            SELECT ps.id AS statement_id, e.full_name AS employee_name, ps.net_paise, ps.prev_net_paise, ps.change_reason
            FROM pay_statements ps
            JOIN pay_runs pr ON pr.id = ps.pay_run_id
            JOIN employees e ON e.id = ps.employee_id
            WHERE pr.org_id = ? AND pr.period_month = ?
            ORDER BY e.employee_code
            """,
            (actor.org_id, period_month),
        )
        out = []
        total_delta = 0
        for r in rows:
            delta = int(r["net_paise"]) - int(r["prev_net_paise"] or 0)
            total_delta += delta
            out.append({
                "statement_id": r["statement_id"],
                "employee_name": r["employee_name"],
                "net_inr": paise_to_str(int(r["net_paise"])),
                "prev_net_inr": paise_to_str(int(r["prev_net_paise"])) if r["prev_net_paise"] is not None else "0.00",
                "delta_inr": paise_to_str(delta),
                "change_reason": r["change_reason"],
                "link_path": f"/payroll?month={period_month}",
            })
        return {"kind": kind, "period": period_month, "rows": out, "summary": {"total_delta_inr": paise_to_str(total_delta)}}

    if kind == "bonus-spend":
        if "finance" not in actor.roles:
            raise HTTPException(status_code=403, detail="Finance role required")
        cycle = await db.fetch_one("SELECT * FROM bonus_cycles WHERE org_id = ? AND period_month = ?", (actor.org_id, period_month))
        if not cycle:
            return {"kind": kind, "period": period_month, "rows": [], "summary": {}}
        rows = await db.fetch_all(
            """
            SELECT bp.request_id, e.full_name AS employee_name, bp.computed_paise, bp.proposed_paise, r.status
            FROM bonus_proposals bp
            JOIN requests r ON r.id = bp.request_id
            JOIN employees e ON e.id = bp.employee_id
            WHERE bp.cycle_id = ?
            """,
            (cycle["id"],),
        )
        approved_paise = sum(int(r["proposed_paise"] or 0) for r in rows if r["status"] == "approved")
        pending_paise = sum(int(r["proposed_paise"] or 0) for r in rows if r["status"] == "pending")
        budget = int(cycle["budget_paise"])
        out = [
            {
                "request_id": r["request_id"],
                "employee_name": r["employee_name"],
                "status": r["status"],
                "proposed_inr": paise_to_str(int(r["proposed_paise"] or 0)),
                "link_path": f"/requests?id={r['request_id']}",
            }
            for r in rows
        ]
        return {
            "kind": kind,
            "period": period_month,
            "rows": out,
            "summary": {
                "budget_inr": paise_to_str(budget),
                "approved_inr": paise_to_str(approved_paise),
                "pending_inr": paise_to_str(pending_paise),
                "remaining_inr": paise_to_str(budget - approved_paise - pending_paise),
            },
        }

    raise HTTPException(status_code=404, detail="Unknown report kind")


@router.post("/api/v1/scenarios/{kind}")
async def run_scenario(kind: str, payload: dict, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    if kind == "staffing":
        if not actor.roles.intersection({"manager", "hr", "org_admin"}):
            raise HTTPException(status_code=403, detail="Manager or HR role required")
        req = StaffingScenarioRequest(**payload)
        team = await db.fetch_one("SELECT min_staff_per_day, name FROM teams WHERE id = ? AND org_id = ?", (req.team_id, actor.org_id))
        if not team:
            raise HTTPException(status_code=404, detail="Team not found")

        shifts = await db.fetch_all(
            "SELECT local_date, employee_id FROM shifts WHERE org_id = ? AND team_id = ? AND local_date BETWEEN ? AND ?",
            (actor.org_id, req.team_id, req.proposed_leave_start, req.proposed_leave_end),
        )
        leaves = await db.fetch_all(
            """
            SELECT lr.employee_id, lr.start_date, lr.end_date
            FROM leave_requests lr JOIN requests r ON r.id = lr.request_id
            WHERE r.org_id = ? AND r.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?
            """,
            (actor.org_id, req.proposed_leave_end, req.proposed_leave_start),
        )
        tasks = await db.fetch_all(
            "SELECT id, title, owner_id, due_date FROM tasks WHERE org_id = ? AND team_id = ? AND status != 'done' AND due_date BETWEEN ? AND ?",
            (actor.org_id, req.team_id, req.proposed_leave_start, req.proposed_leave_end),
        )
        cur = dt.date.fromisoformat(req.proposed_leave_start)
        end = dt.date.fromisoformat(req.proposed_leave_end)
        daily = []
        while cur <= end:
            d = cur.isoformat()
            sched = {s["employee_id"] for s in shifts if s["local_date"] == d}
            absent = {l["employee_id"] for l in leaves if l["start_date"] <= d <= l["end_date"]} | {req.employee_id}
            avail = len(sched - absent) if sched else 0
            daily.append({"local_date": d, "scheduled": len(sched), "projected_available": avail, "gap": max(0, int(team["min_staff_per_day"]) - avail)})
            cur += dt.timedelta(days=1)

        impacted_tasks = []
        for t in tasks:
            eff_owner = req.new_task_owner_id if (t["id"] == req.reassigned_task_id and req.new_task_owner_id) else t["owner_id"]
            eff_due = req.new_due_date if (t["id"] == req.reassigned_task_id and req.new_due_date) else t["due_date"]
            if eff_owner == req.employee_id and req.proposed_leave_start <= eff_due <= req.proposed_leave_end:
                impacted_tasks.append({"id": t["id"], "title": t["title"], "due_date": eff_due})

        return {
            "read_only": True,
            "team_name": team["name"],
            "min_staff_per_day": team["min_staff_per_day"],
            "daily_coverage": daily,
            "remaining_at_risk_tasks": impacted_tasks,
        }

    if kind == "bonus-pool":
        if "finance" not in actor.roles and "org_admin" not in actor.roles:
            raise HTTPException(status_code=403, detail="Finance role required")
        req = BonusPoolScenarioRequest(**payload)
        cycle = await db.fetch_one("SELECT * FROM bonus_cycles WHERE id = ? AND org_id = ?", (req.cycle_id, actor.org_id))
        if not cycle:
            raise HTTPException(status_code=404, detail="Bonus cycle not found")
        budget_paise = str_to_paise(req.proposed_budget_inr)
        rate_bps = req.target_rate_bps if req.target_rate_bps is not None else int(cycle["target_rate_bps"])
        mults = json.loads(cycle["multipliers_json"])

        proposals = await db.fetch_all(
            """
            SELECT bp.request_id, bp.base_snapshot_paise, bp.proposed_paise, bp.override_reason, pr.rating, pr.status AS review_status, e.full_name AS employee_name
            FROM bonus_proposals bp
            JOIN performance_reviews pr ON pr.id = bp.review_id
            JOIN employees e ON e.id = bp.employee_id
            WHERE bp.cycle_id = ?
            """,
            (req.cycle_id,),
        )
        rows = []
        total_paise = 0
        for p in proposals:
            if p["override_reason"] and req.target_rate_bps is None:
                amt = int(p["proposed_paise"] or 0)
            else:
                mult = Decimal(str(mults.get(p["rating"], 0)))
                amt = calc_bonus_paise(int(p["base_snapshot_paise"]), rate_bps, mult)
            total_paise += amt
            rows.append({"employee_name": p["employee_name"], "rating": p["rating"], "simulated_inr": paise_to_str(amt)})

        diff = budget_paise - total_paise
        return {
            "read_only": True,
            "proposed_budget_inr": paise_to_str(budget_paise),
            "target_rate_bps": rate_bps,
            "total_projected_inr": paise_to_str(total_paise),
            "surplus_or_shortfall_inr": paise_to_str(diff),
            "within_budget": diff >= 0,
            "rows": rows,
        }

    raise HTTPException(status_code=404, detail="Unknown scenario kind")
