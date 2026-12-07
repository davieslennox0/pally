"""ADAPTER=db: markets and live prices read from Postgres (written by app/indexer.py on the VPS)."""
from __future__ import annotations

import json
import time

from sqlalchemy import or_, select

from ..db import SessionLocal
from ..models import MarketCache
from .base import Market, Outcome


def _market(data: str) -> Market:
    d = json.loads(data)
    d["outcomes"] = [Outcome(**o) for o in d["outcomes"]]
    m = Market(**d)
    # Status/accepting follow the clock, not the last write.
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())
    if m.end_date and m.end_date[:19] <= now_iso:
        m.accepting_orders, m.active, m.closed = False, False, True
    return m


class DbCacheAdapter:
    venue = "world"

    async def list_markets(self, category: str = "all", limit: int = 20, offset: int = 0, show_all: bool = True,
                           league: str | None = None) -> list[Market]:
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())
        q = select(MarketCache.data).where(or_(MarketCache.end_date.is_(None), MarketCache.end_date > now_iso))
        if category not in ("all", "", None):
            q = q.where(MarketCache.category == category)
        if league:
            q = q.where(MarketCache.league == league)
        if not show_all:
            q = q.where(or_(MarketCache.has_price.is_(True), MarketCache.volume > 0, MarketCache.updown_asset.is_not(None)))
        # Up/Down first (closing soonest), then markets with trades (most recent first), then the rest.
        q = q.order_by(MarketCache.updown_asset.is_(None), MarketCache.has_price.is_(False),
                       MarketCache.last_traded_at.desc().nulls_last(), MarketCache.end_date.asc().nulls_last(), MarketCache.id)
        with SessionLocal() as db:
            rows = db.scalars(q.offset(offset).limit(limit * 4)).all()
        # World runs one market per game for recurring lines (e.g. a team's spread every game night) and
        # publishes no game date, so identical questions are collapsed: the most active one is kept.
        out, seen = [], set()
        for r in rows:
            m = _market(r)
            key = (m.question.strip().lower(), m.extra.get("league"))
            if m.extra.get("updown_asset") or key not in seen:
                seen.add(key)
                out.append(m)
            if len(out) >= limit:
                break
        return out

    def leagues(self, category: str = "sports") -> list[dict]:
        """Open markets per league in a category, most first."""
        from sqlalchemy import func
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())
        q = (select(MarketCache.league, func.count()).where(MarketCache.category == category, MarketCache.league.is_not(None),
             or_(MarketCache.end_date.is_(None), MarketCache.end_date > now_iso)).group_by(MarketCache.league))
        with SessionLocal() as db:
            rows = db.execute(q).all()
        return [{"league": l, "open": n} for l, n in sorted(rows, key=lambda r: -r[1])]

    async def search_markets(self, q: str, limit: int = 20) -> list[Market]:
        with SessionLocal() as db:
            rows = db.scalars(select(MarketCache.data).where(MarketCache.question.ilike(f"%{q}%")).limit(limit)).all()
        return [_market(r) for r in rows]

    async def get_market(self, market_id: str) -> Market | None:
        with SessionLocal() as db:
            row = db.scalar(select(MarketCache.data).where(or_(MarketCache.id == market_id, MarketCache.yes_mint == market_id,
                                                                MarketCache.no_mint == market_id)))
        return _market(row) if row else None

    async def live_prices(self) -> dict[str, dict]:
        """Live oracle prices straight from Pyth's on-chain accounts (no DB), cached 2s per instance."""
        from .world_chain import world_chain
        if not self._live or time.time() - self._live_at > 2:
            self._live, self._live_at = await world_chain.pyth_now(), time.time()
        return self._live

    _live: dict = {}
    _live_at: float = 0.0


db_cache = DbCacheAdapter()
