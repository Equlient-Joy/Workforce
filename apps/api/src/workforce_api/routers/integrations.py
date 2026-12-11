from __future__ import annotations

import json
import secrets
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel

from workforce_api.db import D1Client, new_id, now_ist_date, now_utc_iso
from workforce_api.security import Actor, digest_token, get_current_actor, get_db, require_roles

router = APIRouter(tags=["integrations"])


class DestinationPatch(BaseModel):
    mode: str | None = None  # preview | live
    enabled: bool | None = None


class DigestSendRequest(BaseModel):
    destination_id: str | None = None


async def build_digest_payload(db: D1Client, org_id: str, base_url: str) -> dict:
    pending_row = await db.fetch_one(
        "SELECT COUNT(*) AS cnt FROM requests WHERE org_id = ? AND status IN ('pending', 'awaiting_manager')",
        (org_id,),
    )
    overdue_row = await db.fetch_one(
        "SELECT COUNT(*) AS cnt FROM tasks WHERE org_id = ? AND status != 'done' AND due_date < ?",
        (org_id, now_ist_date()),
    )
    today = now_ist_date()
    leave_row = await db.fetch_one(
        """
        SELECT COUNT(*) AS cnt FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        WHERE r.org_id = ? AND r.status = 'approved' AND ? BETWEEN lr.start_date AND lr.end_date
        """,
        (org_id, today),
    )
    pending_cnt = int(pending_row["cnt"]) if pending_row else 0
    overdue_cnt = int(overdue_row["cnt"]) if overdue_row else 0
    away_cnt = int(leave_row["cnt"]) if leave_row else 0
    summary = f"Workforce Daily Digest ({today}): {pending_cnt} pending approvals, {overdue_cnt} overdue tasks, {away_cnt} away today."
    return {
        "date": today,
        "counts": {"pending_approvals": pending_cnt, "overdue_tasks": overdue_cnt, "away_today": away_cnt},
        "summary": summary,
        "slack_payload": {
            "text": summary,
            "blocks": [
                {"type": "section", "text": {"type": "mrkdwn", "text": f"*{summary}*"}},
                {"type": "section", "text": {"type": "mrkdwn", "text": f"<{base_url}/requests|Open Requests> · <{base_url}/work|Open Work>"}},
            ],
        },
        "teams_payload": {
            "type": "message",
            "attachments": [
                {
                    "contentType": "application/vnd.microsoft.card.adaptive",
                    "content": {
                        "type": "AdaptiveCard",
                        "version": "1.4",
                        "body": [{"type": "TextBlock", "text": summary, "wrap": True}],
                        "actions": [{"type": "Action.OpenUrl", "title": "Open Workforce Requests", "url": f"{base_url}/requests"}],
                    },
                }
            ],
        },
    }


@router.get("/api/v1/integrations/calendar-tokens")
async def list_calendar_tokens(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        "SELECT id, scope, revoked_at, created_at FROM calendar_tokens WHERE account_id = ? ORDER BY created_at DESC",
        (actor.account_id,),
    )
    return {"items": rows}


@router.post("/api/v1/integrations/calendar-token", status_code=201)
async def create_calendar_token(
    scope: str = "team",
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    raw_token = secrets.token_urlsafe(24)
    tid = new_id("ct")
    await db.execute(
        "INSERT INTO calendar_tokens (id, org_id, account_id, token_digest, scope, revoked_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)",
        (tid, actor.org_id, actor.account_id, digest_token(raw_token), scope, now_utc_iso()),
    )
    return {"id": tid, "token": raw_token, "feed_path": f"/api/v1/calendar/feed.ics?token={raw_token}"}


@router.delete("/api/v1/integrations/calendar-token/{token_id}")
async def revoke_calendar_token(
    token_id: str,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    updated = await db.execute(
        "UPDATE calendar_tokens SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL",
        (now_utc_iso(), token_id, actor.account_id),
    )
    if updated == 0:
        raise HTTPException(status_code=404, detail="Calendar token not found")
    return {"id": token_id, "revoked": True}


@router.get("/api/v1/calendar/feed.ics")
async def get_ics_feed(token: str = Query(...), db: D1Client = Depends(get_db)):
    tok = await db.fetch_one(
        """
        SELECT ct.*, a.employee_id, e.team_id
        FROM calendar_tokens ct
        JOIN accounts a ON a.id = ct.account_id
        JOIN employees e ON e.id = a.employee_id
        WHERE ct.token_digest = ? AND ct.revoked_at IS NULL
        """,
        (digest_token(token),),
    )
    if not tok:
        raise HTTPException(status_code=401, detail="Calendar link invalid or revoked")

    shifts = await db.fetch_all(
        """
        SELECT s.*, e.full_name
        FROM shifts s
        JOIN employees e ON e.id = s.employee_id
        WHERE s.org_id = ? AND (? = 'org' OR s.team_id = ?)
        ORDER BY s.local_date
        """,
        (tok["org_id"], tok["scope"], tok["team_id"]),
    )
    leaves = await db.fetch_all(
        """
        SELECT lr.request_id, lr.start_date, lr.end_date, lr.leave_type, e.full_name
        FROM leave_requests lr
        JOIN requests r ON r.id = lr.request_id
        JOIN employees e ON e.id = lr.employee_id
        WHERE r.org_id = ? AND r.status = 'approved' AND (? = 'org' OR e.team_id = ?)
        """,
        (tok["org_id"], tok["scope"], tok["team_id"]),
    )
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Workforce//Office Schedule//EN",
        "CALSCALE:GREGORIAN",
    ]
    for sh in shifts:
        d = sh["local_date"].replace("-", "")
        lines.extend([
            "BEGIN:VEVENT",
            f"UID:shift-{sh['id']}@workforce",
            f"DTSTART;VALUE=DATE:{d}",
            f"DTEND;VALUE=DATE:{d}",
            f"SUMMARY:{sh['full_name']} ({sh['work_mode']} {sh['start_time']}-{sh['end_time']})",
            "END:VEVENT",
        ])
    for lv in leaves:
        ds = lv["start_date"].replace("-", "")
        de = lv["end_date"].replace("-", "")
        lines.extend([
            "BEGIN:VEVENT",
            f"UID:leave-{lv['request_id']}@workforce",
            f"DTSTART;VALUE=DATE:{ds}",
            f"DTEND;VALUE=DATE:{de}",
            f"SUMMARY:{lv['full_name']} — Time Away",
            "END:VEVENT",
        ])
    lines.append("END:VCALENDAR")
    return Response(content="\r\n".join(lines) + "\r\n", media_type="text/calendar; charset=utf-8")


@router.get("/api/v1/integrations/destinations")
async def list_destinations(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all("SELECT * FROM integration_destinations WHERE org_id = ?", (actor.org_id,))
    return {"items": rows}


@router.patch("/api/v1/integrations/destinations/{dest_id}")
async def update_destination(
    dest_id: str,
    payload: DestinationPatch,
    actor: Actor = Depends(require_roles("org_admin")),
    db: D1Client = Depends(get_db),
):
    updates = {}
    if payload.mode is not None:
        if payload.mode not in {"preview", "live"}:
            raise HTTPException(status_code=422, detail="mode must be preview or live")
        updates["mode"] = payload.mode
    if payload.enabled is not None:
        updates["enabled"] = 1 if payload.enabled else 0
    if not updates:
        return {"id": dest_id}
    set_clauses = [f"{k} = ?" for k in updates]
    await db.execute(f"UPDATE integration_destinations SET {', '.join(set_clauses)} WHERE id = ? AND org_id = ?", (*updates.values(), dest_id, actor.org_id))
    return {"id": dest_id, **updates}


@router.get("/api/v1/integrations/digests/preview")
async def preview_digest(request: Request, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    base_url = f"{request.url.scheme}://{request.url.netloc}"
    return await build_digest_payload(db, actor.org_id, base_url)


@router.get("/api/v1/integrations/deliveries")
async def list_deliveries(actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    rows = await db.fetch_all(
        """
        SELECT da.*, idest.name AS destination_name, idest.kind AS destination_kind
        FROM delivery_attempts da
        LEFT JOIN integration_destinations idest ON idest.id = da.destination_id
        WHERE da.org_id = ?
        ORDER BY da.created_at DESC LIMIT 30
        """,
        (actor.org_id,),
    )
    return {"items": rows}


@router.post("/api/v1/integrations/digests/send")
async def send_digest(
    payload: DigestSendRequest,
    request: Request,
    actor: Actor = Depends(require_roles("org_admin", "hr", "manager")),
    db: D1Client = Depends(get_db),
):
    base_url = f"{request.url.scheme}://{request.url.netloc}"
    digest = await build_digest_payload(db, actor.org_id, base_url)
    dests = await db.fetch_all(
        "SELECT * FROM integration_destinations WHERE org_id = ? AND enabled = 1",
        (actor.org_id,),
    )
    if payload.destination_id:
        dests = [d for d in dests if d["id"] == payload.destination_id]

    env = request.scope.get("env")
    results = []
    for d in dests:
        body = digest["slack_payload"] if d["kind"] == "slack" else digest["teams_payload"]
        status = "previewed"
        error_text = None
        if d["mode"] == "live":
            webhook_url = getattr(env, d["secret_env_key"], None) if (env and d["secret_env_key"]) else None
            if not webhook_url:
                status = "failed"
                error_text = "Webhook URL secret not configured"
            else:
                try:
                    try:
                        from workers import fetch as cf_fetch
                        resp = await cf_fetch(
                            webhook_url,
                            method="POST",
                            headers={"Content-Type": "application/json"},
                            body=json.dumps(body),
                        )
                        status_code = int(resp.status)
                    except ImportError:
                        import httpx
                        async with httpx.AsyncClient(timeout=5.0) as hc:
                            resp = await hc.post(webhook_url, json=body)
                            status_code = resp.status_code
                    status = "sent" if status_code < 400 else "failed"
                    if status == "failed":
                        error_text = f"HTTP {status_code}"
                except Exception as exc:
                    status = "failed"
                    error_text = str(exc)

        did = new_id("del")
        idem = f"manual:{now_utc_iso()}:{d['id']}"
        await db.execute(
            """
            INSERT INTO delivery_attempts (id, org_id, job_kind, idempotency_key, destination_id, status, payload_json, error_text, created_at)
            VALUES (?, ?, 'digest', ?, ?, ?, ?, ?, ?)
            """,
            (did, actor.org_id, idem, d["id"], status, json.dumps(body), error_text, now_utc_iso()),
        )
        results.append({"destination_id": d["id"], "status": status, "error_text": error_text})
    return {"results": results, "digest": digest}


@router.post("/api/v1/integrations/jobs/run")
async def trigger_scheduled_jobs(
    request: Request,
    actor: Actor = Depends(require_roles("org_admin", "hr", "manager")),
):
    from workforce_api.jobs import run_scheduled_jobs

    env = request.scope.get("env")
    if env is None or not hasattr(env, "DB"):
        raise HTTPException(status_code=500, detail="DB binding unavailable")
    return await run_scheduled_jobs(env)
