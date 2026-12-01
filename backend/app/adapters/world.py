"""World (world.xyz) adapter — Solana prediction markets.

Markets come from the catalog at WORLD_MARKETS_URL (cursor-paginated), outcome-token
quotes and built transactions from WORLD_ORDER_URL (DFlow `/order`). Both URLs live in
env so an official DFlow key (WORLD_API_KEY, sent as `x-api-key`) can drop in.

Collateral is CASH (Token-2022). 1 CASH = 1 YES + 1 NO; a winning token pays 1 CASH and
World pushes winnings automatically (no claim step). Signing is always client-side.
"""
from __future__ import annotations

import logging
import re
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from ..config import key_headers, settings
from .base import Market, Outcome

log = logging.getLogger("pally.world")

CASH_MINT = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH"
CASH_DECIMALS = 6
PREDICT_PROGRAM = "prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM"

CATEGORIES = ("crypto", "sports", "politics", "culture")
_CATEGORY_WORDS = {
    "crypto": ("crypto", "bitcoin", "btc", "eth", "sol", "token", "coin"),
    "sports": ("sport", "football", "soccer", "nba", "nfl", "mlb", "nhl", "tennis", "ufc", "f1", "match"),
    "politics": ("politic", "election", "president", "senate", "congress", "government", "macro", "fed"),
    "culture": ("culture", "entertainment", "music", "movie", "film", "award", "celebrity", "tv"),
}
_CACHE_TTL = 15.0


class WorldError(RuntimeError):
    pass


def _f(v: Any) -> float | None:
    """Number from int/float/str. Fixed-point fields (`*Fp`) are handled by callers."""
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _prob(v: Any) -> float | None:
    """Price as a 0..1 probability. Accepts 0..1 or cents (0..100)."""
    x = _f(v)
    if x is None:
        return None
    return x / 100.0 if x > 1.0 else x


def _mid(bid: float | None, ask: float | None) -> float | None:
    if bid is not None and ask is not None and ask > 0:
        return round((bid + ask) / 2, 4)
    return ask if ask is not None else bid


def _iso(v: Any) -> str | None:
    if v in (None, ""):
        return None
    if isinstance(v, (int, float)):
        ts = v / 1000 if v > 1e12 else v
        return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
    return str(v)


def _category(raw: dict[str, Any]) -> str:
    hay = " ".join(
        str(raw.get(k) or "") for k in ("category", "seriesCategory", "series", "tags", "eventTicker", "title")
    ).lower()
    for cat in CATEGORIES:
        if any(re.search(rf"\b{re.escape(w)}", hay) for w in _CATEGORY_WORDS[cat]):
            return cat
    return "other"


def _accounts(raw: dict[str, Any]) -> dict[str, Any]:
    """`accounts` maps collateral mint -> {marketLedger, yesMint, noMint, isInitialized}.
    Prefer the CASH entry."""
    acc = raw.get("accounts") or {}
    if isinstance(acc, dict):
        if CASH_MINT in acc and isinstance(acc[CASH_MINT], dict):
            return acc[CASH_MINT]
        for v in acc.values():
            if isinstance(v, dict) and v.get("yesMint"):
                return v
        if acc.get("yesMint"):
            return acc
    if isinstance(acc, list):
        for v in acc:
            if isinstance(v, dict) and v.get("yesMint"):
                return v
    return {}


def parse_market(raw: dict[str, Any]) -> Market:
    acc = _accounts(raw)
    yes_bid, yes_ask = _prob(raw.get("yesBid")), _prob(raw.get("yesAsk"))
    no_bid, no_ask = _prob(raw.get("noBid")), _prob(raw.get("noAsk"))
    status = str(raw.get("status") or "").lower()
    closed = status in ("closed", "settled", "determined", "finalized", "resolved")
    initialized = bool(acc.get("isInitialized", True))
    mid = raw.get("ticker") or raw.get("id") or acc.get("marketLedger") or ""
    meta = raw.get("metadata") or {}
    return Market(
        venue="world",
        id=str(mid),
        question=str(raw.get("title") or raw.get("question") or raw.get("subtitle") or mid),
        slug=raw.get("slug") or raw.get("ticker"),
        image=raw.get("image") or raw.get("imageUrl") or meta.get("image"),
        end_date=_iso(raw.get("closeTime") or raw.get("expirationTime") or raw.get("endDate")),
        volume=_f(raw.get("volume")) or 0.0,
        volume_24h=_f(raw.get("volume24h")) or (_f(raw.get("volume24hFp")) or 0.0),
        liquidity=_f(raw.get("liquidity")) or (_f(raw.get("openInterestFp")) or 0.0),
        outcomes=[
            Outcome(label="Yes", side="YES", asset_id=str(acc.get("yesMint") or ""), price=yes_ask or _mid(yes_bid, yes_ask)),
            Outcome(label="No", side="NO", asset_id=str(acc.get("noMint") or ""), price=no_ask or _mid(no_bid, no_ask)),
        ],
        active=not closed,
        closed=closed,
        accepting_orders=(not closed) and initialized and bool(acc.get("yesMint")),
        event_title=raw.get("eventTitle") or raw.get("eventTicker"),
        resolved_outcome=(str(raw["result"]).capitalize() if raw.get("result") else None),
        extra={
            "category": _category(raw),
            "market_ledger": acc.get("marketLedger"),
            "yes_mint": acc.get("yesMint"),
            "no_mint": acc.get("noMint"),
            "is_initialized": initialized,
            "yes_bid": yes_bid, "yes_ask": yes_ask, "no_bid": no_bid, "no_ask": no_ask,
            "rules": raw.get("rulesPrimary") or raw.get("rules"),
            "close_time": _iso(raw.get("closeTime")),
            "chainlink_market_id": meta.get("chainlink_market_id"),
            "trades_24h": raw.get("trades24h"),
            "unique_traders": raw.get("uniqueTraders"),
            # Up/down markets: price-to-beat + countdown are always shown on cards.
            "price_to_beat": _f(raw.get("priceToBeat") or raw.get("strike") or raw.get("floorStrike") or meta.get("price_to_beat")),
        },
    )


class WorldAdapter:
    venue = "world"

    def __init__(self) -> None:
        self._cache: dict[str, tuple[float, Any]] = {}

    def _headers(self) -> dict[str, str]:
        h = {"accept": "application/json"}
        if settings.WORLD_ORIGIN:
            h["origin"] = settings.WORLD_ORIGIN
        h.update(key_headers(settings.WORLD_API_KEY, settings.WORLD_API_KEY_HEADER))
        return h

    async def _get(self, url: str, params: dict[str, Any] | None = None) -> Any:
        key = url + "?" + "&".join(f"{k}={v}" for k, v in sorted((params or {}).items()))
        hit = self._cache.get(key)
        if hit and time.monotonic() - hit[0] < _CACHE_TTL:
            return hit[1]
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.get(url, params=params, headers=self._headers())
        if r.status_code != 200:
            raise WorldError(f"{url} -> HTTP {r.status_code}: {r.text[:200]}")
        data = r.json()
        self._cache[key] = (time.monotonic(), data)
        return data

    async def fetch_page(self, cursor: str | None = None, limit: int = 100) -> tuple[list[dict[str, Any]], str | None]:
        params: dict[str, Any] = {"limit": limit}
        if cursor:
            params["cursor"] = cursor
        data = await self._get(settings.WORLD_MARKETS_URL, params)
        if isinstance(data, list):
            return data, None
        rows = data.get("markets") or data.get("data") or data.get("items") or []
        return rows, data.get("cursor") or data.get("nextCursor") or data.get("next")

    async def list_markets(self, category: str = "all", limit: int = 20, offset: int = 0) -> list[Market]:
        out: list[Market] = []
        cursor: str | None = None
        for _ in range(40):  # hard page cap
            rows, cursor = await self.fetch_page(cursor)
            for raw in rows:
                m = parse_market(raw)
                if not m.accepting_orders:
                    continue
                if category not in ("all", "", None) and m.extra["category"] != category:
                    continue
                out.append(m)
            if len(out) >= offset + limit or not cursor:
                break
        return out[offset: offset + limit]

    async def search_markets(self, q: str, limit: int = 20) -> list[Market]:
        ql = q.lower()
        return [m for m in await self.list_markets("all", 500) if ql in m.question.lower()][:limit]

    async def get_market(self, market_id: str) -> Market | None:
        for m in await self.list_markets("all", 2000):
            if market_id in (m.id, m.extra.get("market_ledger"), m.extra.get("yes_mint"), m.extra.get("no_mint")):
                return m
        return None


world = WorldAdapter()
