"""DFlow adapter — official route to World prediction markets on Solana.

Metadata:  DFLOW_METADATA_URL  (/api/v1/events, /api/v1/filter_outcome_mints)
Trading:   DFLOW_TRADE_URL     (GET /order — quote, plus a built tx when userPublicKey is set)
Prod hosts need DFLOW_API_KEY, sent as `x-api-key`. Signing is always client-side.

Same interface as `world.py`; market rows share World's catalog shape, so parsing is reused.
"""
from __future__ import annotations

import time
from typing import Any

import httpx

from ..config import key_headers, settings
from .base import Market
from .world import CASH_MINT, parse_market

_CACHE_TTL = 15.0


class DFlowError(RuntimeError):
    def __init__(self, msg: str, status: int | None = None, code: str | None = None):
        super().__init__(msg)
        self.status, self.code = status, code


class DFlowAdapter:
    venue = "world"   # markets are World's; DFlow is the access route

    def __init__(self) -> None:
        self._cache: dict[str, tuple[float, Any]] = {}

    def _headers(self) -> dict[str, str]:
        h = {"accept": "application/json"}
        h.update(key_headers(settings.DFLOW_API_KEY, settings.DFLOW_API_KEY_HEADER))
        return h

    async def _req(self, method: str, url: str, *, params: dict | None = None, json: Any = None, cache: bool = True) -> Any:
        key = f"{method} {url} {sorted((params or {}).items())} {json}"
        hit = self._cache.get(key) if cache else None
        if hit and time.monotonic() - hit[0] < _CACHE_TTL:
            return hit[1]
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.request(method, url, params=params, json=json, headers=self._headers())
        if r.status_code != 200:
            code = None
            try:
                code = r.json().get("code")
            except Exception:
                pass
            raise DFlowError(f"{method} {url} -> HTTP {r.status_code}: {r.text[:200]}", r.status_code, code)
        data = r.json()
        if cache:
            self._cache[key] = (time.monotonic(), data)
        return data

    # --- metadata -----------------------------------------------------------
    async def events(self, cursor: str | None = None, limit: int = 200) -> tuple[list[dict], str | None]:
        params: dict[str, Any] = {"withNestedMarkets": "true", "status": "active", "limit": limit}
        if cursor:
            params["cursor"] = cursor
        data = await self._req("GET", f"{settings.DFLOW_METADATA_URL}/api/v1/events", params=params)
        rows = data.get("events", data) if isinstance(data, dict) else data
        return rows, (data.get("cursor") if isinstance(data, dict) else None)

    async def list_markets(self, category: str = "all", limit: int = 20, offset: int = 0) -> list[Market]:
        out: list[Market] = []
        cursor: str | None = None
        for _ in range(20):
            events, cursor = await self.events(cursor)
            for ev in events:
                for raw in ev.get("markets") or []:
                    raw = {**raw, "eventTitle": ev.get("title"), "eventTicker": ev.get("ticker"),
                           "category": raw.get("category") or ev.get("category"),
                           "image": raw.get("image") or ev.get("imageUrl")}
                    m = parse_market(raw)
                    m.extra["settlement_mint"] = _settlement_mint(raw)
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

    async def filter_outcome_mints(self, mints: list[str]) -> Any:
        return await self._req("POST", f"{settings.DFLOW_METADATA_URL}/api/v1/filter_outcome_mints",
                               json={"addresses": mints}, cache=False)

    # --- trading ------------------------------------------------------------
    async def order(self, input_mint: str, output_mint: str, amount: int, *,
                    user: str | None = None, slippage_bps: int = 200) -> dict[str, Any]:
        """Quote only when `user` is None; with `user`, also the unsigned tx. Venue = ORDER_VENUE (dflow | world);
        World's order endpoint speaks the same /order protocol."""
        params: dict[str, Any] = {"inputMint": input_mint, "outputMint": output_mint, "amount": amount,
                                  "slippageBps": slippage_bps, "predictionMarketSlippageBps": max(slippage_bps, 300)}
        if user:
            params["userPublicKey"] = user
        if settings.ORDER_VENUE == "world":
            async with httpx.AsyncClient(timeout=20) as c:
                h = {"accept": "application/json", "user-agent": "Pally/1.0", **key_headers(settings.WORLD_API_KEY, settings.WORLD_API_KEY_HEADER or "x-api-key")}
                r = await c.get(settings.WORLD_ORDER_URL, params=params, headers=h)
            if r.status_code != 200:
                code = None
                try:
                    code = r.json().get("code")
                except Exception:  # noqa: BLE001
                    pass
                raise DFlowError(f"world /order -> HTTP {r.status_code}: {r.text[:200]}", r.status_code, code)
            return r.json()
        return await self._req("GET", f"{settings.DFLOW_TRADE_URL}/order", params=params, cache=False)


def _settlement_mint(raw: dict[str, Any]) -> str | None:
    acc = raw.get("accounts")
    if isinstance(acc, dict):
        if CASH_MINT in acc:
            return CASH_MINT
        keys = [k for k, v in acc.items() if isinstance(v, dict)]
        return keys[0] if keys else None
    return raw.get("settlementMint")


dflow = DFlowAdapter()


def active_adapter():
    """ADAPTER=dflow|world|world_chain."""
    if settings.ADAPTER == "db":
        from .db_cache import db_cache
        return db_cache
    if settings.ADAPTER == "world_chain":
        from .world_chain import world_chain
        return world_chain
    if settings.ADAPTER == "world":
        from .world import world
        return world
    return dflow
