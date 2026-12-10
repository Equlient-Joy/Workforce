from __future__ import annotations

import json
from typing import Any
from workforce_api.db import D1Client, new_id, now_utc_iso


def build_audit_stmt(
    db: D1Client,
    *,
    org_id: str,
    actor_account_id: str | None,
    object_type: str,
    object_id: str,
    action: str,
    changed_fields: list[str] | dict[str, Any],
    where_sql: str | None = None,
    where_params: tuple[Any, ...] = (),
) -> Any:
    base_params: tuple[Any, ...] = (
        new_id("aud"),
        org_id,
        actor_account_id,
        object_type,
        object_id,
        action,
        json.dumps(changed_fields),
        now_utc_iso(),
    )
    if where_sql:
        return db.prepare(
            f"""
            INSERT INTO audit_events (id, org_id, actor_account_id, object_type, object_id, action, changed_fields_json, created_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?
            WHERE {where_sql}
            """,
            (*base_params, *where_params),
        )
    return db.prepare(
        """
        INSERT INTO audit_events (id, org_id, actor_account_id, object_type, object_id, action, changed_fields_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        base_params,
    )


def build_notification_stmt(
    db: D1Client,
    *,
    org_id: str,
    recipient_account_id: str,
    kind: str,
    title: str,
    link_path: str,
) -> Any:
    return db.prepare(
        """
        INSERT INTO notifications (id, org_id, recipient_account_id, kind, title, link_path, read_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
        """,
        (
            new_id("ntf"),
            org_id,
            recipient_account_id,
            kind,
            title,
            link_path,
            now_utc_iso(),
        ),
    )
