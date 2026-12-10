from __future__ import annotations

import datetime as dt
import uuid
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

IST = dt.timezone(dt.timedelta(hours=5, minutes=30), name="Asia/Kolkata")
UTC = dt.timezone.utc


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def now_utc() -> dt.datetime:
    return dt.datetime.now(UTC)


def now_utc_iso() -> str:
    return now_utc().replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_utc_iso(value: str) -> dt.datetime:
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def to_ist_date(utc_iso: str) -> str:
    return parse_utc_iso(utc_iso).astimezone(IST).date().isoformat()


def now_ist_date() -> str:
    return now_utc().astimezone(IST).date().isoformat()


def iter_workdays(
    start_date: str,
    end_date: str,
    *,
    working_weekdays: set[int],
    holidays: set[str],
    scheduled_dates: set[str] | None = None,
) -> list[str]:
    """Return IST local dates (YYYY-MM-DD) charged as workdays in [start_date, end_date]."""
    start = dt.date.fromisoformat(start_date)
    end = dt.date.fromisoformat(end_date)
    if end < start:
        return []
    days: list[str] = []
    cur = start
    while cur <= end:
        iso = cur.isoformat()
        if iso not in holidays:
            if scheduled_dates is not None and iso in scheduled_dates:
                days.append(iso)
            elif cur.isoweekday() in working_weekdays:
                days.append(iso)
        cur += dt.timedelta(days=1)
    return days


def calc_bonus_paise(base_paise: int, target_rate_bps: int, multiplier: Decimal | str | float | int) -> int:
    """Compute bonus in integer paise using Decimal half-up rounding."""
    base = Decimal(base_paise)
    rate = Decimal(target_rate_bps) / Decimal(10_000)
    mult = Decimal(str(multiplier))
    raw = base * rate * mult
    return int(raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def paise_to_str(paise: int) -> str:
    sign = "-" if paise < 0 else ""
    amt = Decimal(abs(paise)) / Decimal(100)
    return f"{sign}{amt:.2f}"


def str_to_paise(amount: str | Decimal | int | float) -> int:
    dec = Decimal(str(amount))
    return int((dec * Decimal(100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _to_py(val: Any) -> Any:
    if hasattr(val, "to_py"):
        return val.to_py()
    return val


def _row_to_dict(row: Any) -> dict[str, Any]:
    row = _to_py(row)
    if row is None:
        return {}
    if isinstance(row, dict):
        return {k: _to_py(v) for k, v in row.items()}
    return dict(row)


class D1Client:
    """Bounded Cloudflare D1 repository wrapper."""

    def __init__(self, binding: Any):
        self._db = binding

    def prepare(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        stmt = self._db.prepare(sql)
        if params:
            return stmt.bind(*params)
        return stmt

    async def fetch_all(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        res = await self.prepare(sql, params).all()
        rows = getattr(res, "results", None)
        if rows is None and isinstance(res, dict):
            rows = res.get("results", [])
        rows = _to_py(rows) or []
        return [_row_to_dict(r) for r in rows]

    async def fetch_one(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        rows = await self.fetch_all(sql, params)
        return rows[0] if rows else None

    async def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> int:
        res = await self.prepare(sql, params).run()
        meta = _to_py(getattr(res, "meta", None) or (res.get("meta") if isinstance(res, dict) else {})) or {}
        return int(meta.get("changes", 0) or 0)

    async def batch(self, stmts: list[Any]) -> list[dict[str, Any]]:
        if not stmts:
            return []
        raw_results = await self._db.batch(stmts)
        raw_results = _to_py(raw_results) or []
        out: list[dict[str, Any]] = []
        for item in raw_results:
            item_py = _to_py(item)
            if isinstance(item_py, dict):
                meta = _to_py(item_py.get("meta", {})) or {}
                rows = [_row_to_dict(r) for r in (_to_py(item_py.get("results")) or [])]
            else:
                meta = _to_py(getattr(item_py, "meta", {})) or {}
                rows = [_row_to_dict(r) for r in (_to_py(getattr(item_py, "results", None)) or [])]
            out.append({"changes": int(meta.get("changes", 0) or 0), "results": rows})
        return out
