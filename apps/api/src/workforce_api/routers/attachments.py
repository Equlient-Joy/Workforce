from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile

from workforce_api.audit import build_audit_stmt
from workforce_api.db import D1Client, new_id, now_utc_iso
from workforce_api.security import Actor, get_current_actor, get_db

router = APIRouter(prefix="/api/v1/attachments", tags=["attachments"])

ALLOWED_MIME = {"application/pdf", "image/jpeg", "image/png"}


def _get_r2(request: Request):
    env = request.scope.get("env")
    if env is None or not hasattr(env, "FILES"):
        raise HTTPException(status_code=500, detail="R2 binding unavailable")
    return env.FILES, int(getattr(env, "MAX_ATTACHMENT_BYTES", 5_242_880))


async def _read_r2_bytes(obj) -> bytes:
    body = getattr(obj, "body", obj)
    if isinstance(body, (bytes, bytearray)):
        return bytes(body)
    if hasattr(obj, "arrayBuffer"):
        buf = await obj.arrayBuffer()
        if hasattr(buf, "to_py"):
            return bytes(buf.to_py())
        return bytes(buf)
    if hasattr(body, "read"):
        return await body.read()
    return bytes(body)


@router.post("", status_code=201)
async def upload_attachment(
    request: Request,
    file: UploadFile = File(...),
    owner_type: str = Form("expense"),
    owner_id: str = Form("pending"),
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_MIME:
        raise HTTPException(status_code=415, detail="Only PDF, JPEG, and PNG files are allowed")

    data = await file.read()
    r2, max_bytes = _get_r2(request)
    if len(data) == 0 or len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File size must be between 1 byte and {max_bytes} bytes")

    att_id = new_id("att")
    safe_name = (file.filename or "upload.bin").replace("/", "_").replace("\\", "_")
    r2_key = f"uploads/{actor.org_id}/{att_id}/{safe_name}"
    now_iso = now_utc_iso()

    await db.execute(
        """
        INSERT INTO attachments (id, org_id, r2_key, filename, content_type, size_bytes, owner_type, owner_id, status, uploaded_by_account_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
        """,
        (att_id, actor.org_id, r2_key, safe_name, content_type, len(data), owner_type, owner_id, actor.account_id, now_iso),
    )

    await r2.put(r2_key, data, {"contentType": content_type})
    await db.batch([
        db.prepare("UPDATE attachments SET status = 'ready' WHERE id = ?", (att_id,)),
        build_audit_stmt(
            db,
            org_id=actor.org_id,
            actor_account_id=actor.account_id,
            object_type="attachment",
            object_id=att_id,
            action="upload",
            changed_fields=["status", "size_bytes"],
        ),
    ])
    return {"id": att_id, "filename": safe_name, "content_type": content_type, "size_bytes": len(data), "status": "ready"}


@router.get("/{attachment_id}")
async def download_attachment(
    attachment_id: str,
    request: Request,
    actor: Actor = Depends(get_current_actor),
    db: D1Client = Depends(get_db),
):
    att = await db.fetch_one(
        "SELECT * FROM attachments WHERE id = ? AND org_id = ?",
        (attachment_id, actor.org_id),
    )
    if not att or att["status"] != "ready":
        raise HTTPException(status_code=404, detail="Attachment not found")

    allowed = att["uploaded_by_account_id"] == actor.account_id or "org_admin" in actor.roles
    if att["owner_type"] == "policy_version":
        allowed = True
    elif att["owner_type"] == "expense" and "finance" in actor.roles:
        allowed = True
    elif att["owner_type"] == "ticket" and actor.roles.intersection({"office_services", "hr"}):
        allowed = True

    if not allowed:
        raise HTTPException(status_code=403, detail="Not authorized to access this attachment")

    r2, _ = _get_r2(request)
    obj = await r2.get(att["r2_key"])
    if not obj:
        raise HTTPException(status_code=404, detail="Attachment bytes missing from storage")

    raw = await _read_r2_bytes(obj)
    return Response(
        content=raw,
        media_type=att["content_type"],
        headers={
            "Content-Disposition": f'inline; filename="{att["filename"]}"',
            "Cache-Control": "private, no-store",
        },
    )
