from __future__ import annotations

import datetime as dt
import secrets
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from workforce_api.audit import build_audit_stmt
from workforce_api.db import D1Client, new_id, now_utc, now_utc_iso, parse_utc_iso
from workforce_api.security import (
    LOCKOUT_MINUTES,
    MAX_LOGIN_FAILURES,
    SESSION_COOKIE_NAME,
    SESSION_TTL_DAYS,
    Actor,
    digest_token,
    get_current_actor,
    get_db,
    verify_password_async,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


@router.get("/demo-accounts")
async def demo_accounts(request: Request, db: D1Client = Depends(get_db)):
    env = request.scope.get("env")
    if env and getattr(env, "APP_ENV", "local") == "prod_locked":
        return {"accounts": []}
    rows = await db.fetch_all(
        """
        SELECT a.email, e.full_name, e.title,
               GROUP_CONCAT(ra.role) AS roles_csv
        FROM accounts a
        JOIN employees e ON e.id = a.employee_id
        JOIN role_assignments ra ON ra.account_id = a.id
        WHERE a.is_active = 1
        GROUP BY a.id, a.email, e.full_name, e.title
        ORDER BY e.employee_code
        """
    )
    return {
        "accounts": [
            {
                "email": r["email"],
                "full_name": r["full_name"],
                "title": r["title"],
                "roles": (r["roles_csv"] or "").split(",") if r["roles_csv"] else [],
            }
            for r in rows
        ]
    }


@router.post("/login")
async def login(payload: LoginRequest, request: Request, response: Response, db: D1Client = Depends(get_db)):
    email = payload.email.strip().lower()
    acc = await db.fetch_one(
        """
        SELECT a.*, e.full_name, e.team_id, e.status AS emp_status
        FROM accounts a
        JOIN employees e ON e.id = a.employee_id
        WHERE LOWER(a.email) = ?
        """,
        (email,),
    )
    if not acc or int(acc["is_active"]) != 1 or acc["emp_status"] != "active":
        raise HTTPException(status_code=401, detail="Invalid credentials")

    if acc["locked_until"] and parse_utc_iso(acc["locked_until"]) > now_utc():
        raise HTTPException(status_code=429, detail="Too many failed login attempts; try again later")

    if not await verify_password_async(payload.password, acc["password_hash"]):
        attempts = int(acc["failed_attempts"]) + 1
        locked_until = None
        if attempts >= MAX_LOGIN_FAILURES:
            locked_until = (
                (now_utc() + dt.timedelta(minutes=LOCKOUT_MINUTES))
                .replace(microsecond=0)
                .isoformat()
                .replace("+00:00", "Z")
            )
        await db.execute(
            "UPDATE accounts SET failed_attempts = ?, locked_until = ? WHERE id = ?",
            (attempts, locked_until, acc["id"]),
        )
        raise HTTPException(status_code=401, detail="Invalid credentials")

    raw_token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(24)
    session_id = new_id("ses")
    now = now_utc()
    expires = (now + dt.timedelta(days=SESSION_TTL_DAYS)).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    await db.batch([
        db.prepare("UPDATE accounts SET failed_attempts = 0, locked_until = NULL WHERE id = ?", (acc["id"],)),
        db.prepare(
            """
            INSERT INTO sessions (id, account_id, token_digest, csrf_token, expires_at, revoked_at, created_at)
            VALUES (?, ?, ?, ?, ?, NULL, ?)
            """,
            (session_id, acc["id"], digest_token(raw_token), csrf_token, expires, now_utc_iso()),
        ),
        build_audit_stmt(
            db,
            org_id=acc["org_id"],
            actor_account_id=acc["id"],
            object_type="session",
            object_id=session_id,
            action="login",
            changed_fields=["sessions"],
        ),
    ])

    is_https = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=is_https,
        samesite="lax",
        path="/",
        max_age=SESSION_TTL_DAYS * 86400,
    )

    roles_rows = await db.fetch_all(
        "SELECT role, scope_type, scope_id FROM role_assignments WHERE account_id = ?",
        (acc["id"],),
    )
    return {
        "account_id": acc["id"],
        "employee_id": acc["employee_id"],
        "org_id": acc["org_id"],
        "email": acc["email"],
        "full_name": acc["full_name"],
        "team_id": acc["team_id"],
        "roles": sorted({r["role"] for r in roles_rows}),
        "csrf_token": csrf_token,
    }


@router.get("/me")
async def me(actor: Actor = Depends(get_current_actor)):
    return {
        "account_id": actor.account_id,
        "employee_id": actor.employee_id,
        "org_id": actor.org_id,
        "email": actor.email,
        "full_name": actor.full_name,
        "team_id": actor.team_id,
        "roles": sorted(actor.roles),
        "team_scopes": sorted(actor.team_scopes),
        "csrf_token": actor.csrf_token,
    }


@router.post("/logout")
async def logout(response: Response, actor: Actor = Depends(get_current_actor), db: D1Client = Depends(get_db)):
    await db.batch([
        db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?", (now_utc_iso(), actor.session_id)),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="session",
            object_id=actor.session_id,
            action="logout",
            changed_fields=["revoked_at"],
        ),
    ])
    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    return {"status": "logged_out"}
