from __future__ import annotations

import pathlib
import sqlite3
from dataclasses import dataclass
from typing import Any

import httpx
import pytest

from workforce_api.main import app

MIGRATIONS_DIR = pathlib.Path(__file__).resolve().parents[1] / "migrations"


class FakeD1Result:
    def __init__(self, results: list[dict[str, Any]], changes: int = 0):
        self.results = results
        self.meta = {"changes": changes}
        self.success = True


class FakeD1Statement:
    def __init__(self, conn: sqlite3.Connection, sql: str, params: tuple[Any, ...] = ()):
        self._conn = conn
        self._sql = sql
        self._params = params

    def bind(self, *params: Any) -> "FakeD1Statement":
        return FakeD1Statement(self._conn, self._sql, params)

    def _exec(self) -> FakeD1Result:
        cur = self._conn.cursor()
        cur.execute(self._sql, self._params)
        if cur.description is not None:
            cols = [d[0] for d in cur.description]
            rows = [dict(zip(cols, row)) for row in cur.fetchall()]
            return FakeD1Result(rows, changes=0)
        return FakeD1Result([], changes=cur.rowcount if cur.rowcount != -1 else 0)

    async def all(self) -> FakeD1Result:
        res = self._exec()
        self._conn.commit()
        return res

    async def first(self) -> dict[str, Any] | None:
        res = self._exec()
        self._conn.commit()
        return res.results[0] if res.results else None

    async def run(self) -> FakeD1Result:
        res = self._exec()
        self._conn.commit()
        return res


class FakeD1Database:
    def __init__(self, conn: sqlite3.Connection):
        self._conn = conn

    def prepare(self, sql: str) -> FakeD1Statement:
        return FakeD1Statement(self._conn, sql)

    async def batch(self, stmts: list[FakeD1Statement]) -> list[FakeD1Result]:
        results: list[FakeD1Result] = []
        try:
            self._conn.execute("BEGIN IMMEDIATE")
            for stmt in stmts:
                results.append(stmt._exec())
            self._conn.commit()
        except Exception:
            self._conn.rollback()
            raise
        return results


@dataclass
class FakeR2Object:
    body: bytes
    http_metadata: dict[str, str]


class FakeR2Bucket:
    def __init__(self):
        self._store: dict[str, FakeR2Object] = {
            "seed/policy-handbook-v2.pdf": FakeR2Object(b"%PDF-1.4\n%%EOF\n", {"contentType": "application/pdf"}),
            "seed/receipt-taxi.png": FakeR2Object(b"\x89PNG\r\n\x1a\n", {"contentType": "image/png"}),
        }

    async def put(self, key: str, value: bytes, httpMetadata: dict[str, str] | None = None) -> None:
        self._store[key] = FakeR2Object(bytes(value), httpMetadata or {})

    async def get(self, key: str) -> FakeR2Object | None:
        return self._store.get(key)

    async def delete(self, key: str) -> None:
        self._store.pop(key, None)


class FakeKVNamespace:
    def __init__(self):
        self._store: dict[str, bytes] = {
            "seed/policy-handbook-v2.pdf": b"%PDF-1.4\n%%EOF\n",
            "seed/receipt-taxi.png": b"\x89PNG\r\n\x1a\n",
        }

    async def put(self, key: str, value: bytes) -> None:
        self._store[key] = bytes(value)

    async def get(self, key: str, type: str = "text") -> bytes | str | None:
        raw = self._store.get(key)
        if raw is None:
            return None
        if type == "arrayBuffer":
            return raw
        return raw.decode("utf-8", errors="replace")


class FakeEnv:
    def __init__(self, db: FakeD1Database, files: FakeR2Bucket):
        self.DB = db
        self.FILES = files
        self.FILES_KV = FakeKVNamespace()
        self.APP_ENV = "test"
        self.BUSINESS_TIMEZONE = "Asia/Kolkata"
        self.INTEGRATION_MODE = "preview"
        self.MAX_ATTACHMENT_BYTES = "5242880"


@pytest.fixture()
def anyio_backend():
    return "asyncio"


@pytest.fixture()
def env() -> FakeEnv:
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript((MIGRATIONS_DIR / "0001_initial.sql").read_text(encoding="utf-8"))
    conn.executescript((MIGRATIONS_DIR / "0002_seed.sql").read_text(encoding="utf-8"))
    return FakeEnv(FakeD1Database(conn), FakeR2Bucket())


@pytest.fixture()
async def client(env: FakeEnv):
    async def asgi_with_env(scope, receive, send):
        if scope["type"] == "http":
            scope["env"] = env
        await app(scope, receive, send)

    transport = httpx.ASGITransport(app=asgi_with_env)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


async def login_as(client: httpx.AsyncClient, email: str, password: str = "DemoPass!2026") -> str:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["csrf_token"]
