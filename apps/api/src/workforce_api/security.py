from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import secrets
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urlparse

from fastapi import Depends, HTTPException, Request

from workforce_api.db import D1Client, now_utc, now_utc_iso, parse_utc_iso

SESSION_COOKIE_NAME = "wf_session"
SESSION_TTL_DAYS = 7
MAX_LOGIN_FAILURES = 5
LOCKOUT_MINUTES = 5


@dataclass
class Actor:
    account_id: str
    employee_id: str
    org_id: str
    email: str
    full_name: str
    team_id: str
    roles: set[str]
    team_scopes: set[str]
    queue_scopes: set[str]
    session_id: str
    csrf_token: str


def hash_password(password: str, *, salt: bytes | None = None, iterations: int = 100_000) -> str:
    salt = salt or secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2_sha256${iterations}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iters_s, salt_b64, hash_b64 = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iters_s))
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


async def verify_password_async(password: str, stored_hash: str) -> bool:
    try:
        import js
        from pyodide.ffi import to_js

        algo, iters_s, salt_b64, hash_b64 = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        pw_arr = js.Uint8Array.new(list(password.encode("utf-8")))
        salt_arr = js.Uint8Array.new(list(salt))
        key = await js.crypto.subtle.importKey(
            "raw", pw_arr, to_js({"name": "PBKDF2"}), False, to_js(["deriveBits"])
        )
        bits = await js.crypto.subtle.deriveBits(
            to_js({"name": "PBKDF2", "salt": salt_arr, "iterations": int(iters_s), "hash": "SHA-256"}),
            key,
            256,
        )
        dk = bytes(js.Uint8Array.new(bits).to_py())
        return hmac.compare_digest(dk, expected)
    except ImportError:
        return verify_password(password, stored_hash)


def digest_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def get_db(request: Request) -> D1Client:
    env = request.scope.get("env")
    if env is None or not hasattr(env, "DB"):
        raise HTTPException(status_code=500, detail="DB binding unavailable")
    return D1Client(env.DB)


def _check_origin(request: Request) -> None:
    fwd_host = request.headers.get("x-forwarded-host", "").split(",")[0].strip()
    expected_host = fwd_host or request.headers.get("host") or request.url.netloc
    origin = request.headers.get("origin")
    if origin:
        parsed = urlparse(origin)
        if parsed.netloc != expected_host:
            raise HTTPException(status_code=403, detail="Origin mismatch")
        return
    referer = request.headers.get("referer")
    if referer:
        parsed = urlparse(referer)
        if parsed.netloc != expected_host:
            raise HTTPException(status_code=403, detail="Referer mismatch")
        return
    raise HTTPException(status_code=403, detail="Origin header required for write requests")


async def get_current_actor(request: Request, db: D1Client = Depends(get_db)) -> Actor:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")

    row = await db.fetch_one(
        """
        SELECT s.id AS session_id, s.csrf_token, s.expires_at, s.revoked_at,
               a.id AS account_id, a.org_id, a.employee_id, a.email, a.is_active,
               e.full_name, e.team_id, e.status AS emp_status
        FROM sessions s
        JOIN accounts a ON a.id = s.account_id
        JOIN employees e ON e.id = a.employee_id
        WHERE s.token_digest = ?
        """,
        (digest_token(token),),
    )
    if not row or row["revoked_at"] is not None:
        raise HTTPException(status_code=401, detail="Invalid or revoked session")
    if int(row["is_active"]) != 1 or row["emp_status"] != "active":
        raise HTTPException(status_code=401, detail="Account is inactive")
    if parse_utc_iso(row["expires_at"]) <= now_utc():
        raise HTTPException(status_code=401, detail="Session expired")

    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        _check_origin(request)
        csrf = request.headers.get("x-csrf-token", "")
        if not csrf or not hmac.compare_digest(csrf, row["csrf_token"]):
            raise HTTPException(status_code=403, detail="Invalid CSRF token")

    role_rows = await db.fetch_all(
        "SELECT role, scope_type, scope_id FROM role_assignments WHERE account_id = ? AND org_id = ?",
        (row["account_id"], row["org_id"]),
    )
    roles = {r["role"] for r in role_rows}
    team_scopes = {r["scope_id"] for r in role_rows if r["scope_type"] == "team" and r["scope_id"]}
    queue_scopes = {r["scope_id"] for r in role_rows if r["scope_type"] == "queue" and r["scope_id"]}

    return Actor(
        account_id=row["account_id"],
        employee_id=row["employee_id"],
        org_id=row["org_id"],
        email=row["email"],
        full_name=row["full_name"],
        team_id=row["team_id"],
        roles=roles,
        team_scopes=team_scopes,
        queue_scopes=queue_scopes,
        session_id=row["session_id"],
        csrf_token=row["csrf_token"],
    )


def require_roles(*allowed_roles: str) -> Callable:
    async def _guard(actor: Actor = Depends(get_current_actor)) -> Actor:
        if not actor.roles.intersection(allowed_roles):
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return actor

    return _guard


def is_manager_of(actor: Actor, target_team_id: str, target_manager_id: str | None) -> bool:
    if "hr" in actor.roles or "org_admin" in actor.roles:
        return True
    if "manager" in actor.roles:
        if target_manager_id == actor.employee_id:
            return True
        if target_team_id in actor.team_scopes:
            return True
    return False
