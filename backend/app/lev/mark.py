"""Mark price and stale-offer rule for Pally Leverage.

mark = World YES mid in bps, from the live order book (cached 10s), falling back to the indexer's market cache.
An offer is stale when |entry - mark| > 25% of the band half-width (long: entry/lev, short: (10000-entry)/lev).
"""
from __future__ import annotations

import json
import time

import httpx
from sqlalchemy import select

from .. import world_api
from ..db import SessionLocal
from ..models import MarketCache

BPS = 10_000
MIN_ENTRY, MAX_ENTRY = 100, 9_900
STALE_FRACTION = 0.25
_cache: dict[str, tuple[int | None, float]] = {}
_http = httpx.Client(timeout=10)


def market(ledger: str) -> dict | None:
    with SessionLocal() as db:
        row = db.scalar(select(MarketCache.data).where(MarketCache.id == ledger))
    return json.loads(row) if row else None


def half_width(side: str, entry_bps: int, leverage: int) -> float:
    return (entry_bps if side == "long" else BPS - entry_bps) / leverage


def is_stale(side: str, entry_bps: int, leverage: int, mark_bps: int | None) -> bool:
    if mark_bps is None:
        return True                      # no price -> treat as stale (don't let anyone fade blind)
    return abs(entry_bps - mark_bps) > STALE_FRACTION * half_width(side, entry_bps, leverage)


def mid(ledger: str, max_age: float = 10.0, m: dict | None = None) -> int | None:
    hit = _cache.get(ledger)
    if hit and time.time() - hit[1] < max_age:
        return hit[0]
    m = m or market(ledger)
    if not m:
        _cache[ledger] = (None, time.time())
        return None
    val = None
    ticker = m.get("extra", {}).get("ticker") or m.get("slug")
    if ticker:
        try:
            r = _http.get(f"{world_api.API}/market/{ticker}/orderbook", headers=world_api.headers())
            if r.status_code == 200:
                y = r.json().get("yes") or {}
                vals = [float(v) for v in (y.get("bid"), y.get("ask")) if v is not None]
                if len(vals) == 2:
                    val = round(sum(vals) / 2 * BPS)
        except (httpx.HTTPError, ValueError):
            pass
    if val is None:
        e = m.get("extra", {})
        if e.get("yes_bid") is not None and e.get("yes_ask") is not None:
            val = round((e["yes_bid"] + e["yes_ask"]) / 2 * BPS)
    _cache[ledger] = (val, time.time())
    return val
