from __future__ import annotations

import calendar
import datetime as dt
import json
from typing import Any

from workforce_api.db import IST, D1Client, new_id, now_utc, now_utc_iso
from workforce_api.routers.integrations import build_digest_payload


async def run_scheduled_jobs(env: Any, current_utc: dt.datetime | None = None) -> dict[str, int]:
    """Generate due recurring tasks (IST) and process daily integration digests idempotently."""
    db = D1Client(env.DB)
    now_dt = current_utc or now_utc()
    ist_date = now_dt.astimezone(IST).date()
    ist_iso = ist_date.isoformat()
    iso_weekday = ist_date.isoweekday()
    last_dom = calendar.monthrange(ist_date.year, ist_date.month)[1]

    templates = await db.fetch_all("SELECT * FROM recurring_templates WHERE active = 1")
    created_tasks = 0
    now_iso = now_utc_iso()
    for tpl in templates:
        should_run = False
        if tpl["cadence"] == "weekly" and tpl["weekdays_json"]:
            weekdays = set(json.loads(tpl["weekdays_json"]))
            should_run = iso_weekday in weekdays
        elif tpl["cadence"] == "monthly" and tpl["day_of_month"]:
            target_dom = min(int(tpl["day_of_month"]), last_dom)
            should_run = ist_date.day == target_dom

        if should_run:
            changes = await db.execute(
                """
                INSERT OR IGNORE INTO tasks (id, org_id, project_id, team_id, title, description, owner_id, priority, status, due_date, recurring_template_id, scheduled_date, version, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, 1, ?, ?)
                """,
                (
                    new_id("task"),
                    tpl["org_id"],
                    tpl["project_id"],
                    tpl["team_id"],
                    tpl["title"],
                    tpl["description"],
                    tpl["assignee_id"],
                    tpl["priority"],
                    ist_iso,
                    tpl["id"],
                    ist_iso,
                    now_iso,
                    now_iso,
                ),
            )
            created_tasks += changes

    # Bounded digest dispatch per org/destination per IST day
    orgs = await db.fetch_all("SELECT id FROM organizations")
    digests_logged = 0
    for org in orgs:
        digest = await build_digest_payload(db, org["id"], "https://workforce-web.pages.dev")
        dests = await db.fetch_all(
            "SELECT * FROM integration_destinations WHERE org_id = ? AND enabled = 1 LIMIT 10",
            (org["id"],),
        )
        for dest in dests:
            idem = f"{ist_iso}:{dest['id']}"
            body = digest["slack_payload"] if dest["kind"] == "slack" else digest["teams_payload"]
            status = "previewed" if dest["mode"] == "preview" else "pending"
            changes = await db.execute(
                """
                INSERT OR IGNORE INTO delivery_attempts (id, org_id, job_kind, idempotency_key, destination_id, status, payload_json, error_text, created_at)
                VALUES (?, ?, 'digest', ?, ?, ?, ?, NULL, ?)
                """,
                (new_id("del"), org["id"], idem, dest["id"], status, json.dumps(body), now_iso),
            )
            digests_logged += changes

    return {"created_tasks": created_tasks, "digests_logged": digests_logged, "ist_date": ist_iso}
