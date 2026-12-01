"""pally-indexer: scans World on Solana every 15s and writes markets + live prices to Postgres.

Runs on the VPS under pm2 (not serverless), so the API only ever reads Postgres.
    .venv/bin/python -m app.indexer
Only rows whose content changed are written.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .adapters.world_chain import world_chain as w
from .config import settings
from .db import SessionLocal, init_db
from .logs import log_event, setup_logging
from .models import KV, LivePrice, MarketCache

INTERVAL = 15
setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally.indexer")
_hashes: dict[str, str] = {}


def _row(m) -> dict:  # noqa: ANN001
    d = m.to_dict()
    return {"id": m.id, "yes_mint": m.extra["yes_mint"], "no_mint": m.extra["no_mint"], "category": m.extra["category"],
            "league": m.extra.get("league"), "updown_asset": m.extra.get("updown_asset"), "question": m.question,
            "end_date": m.end_date, "has_price": m.outcomes[0].price is not None, "last_traded_at": m.extra.get("last_traded_at"),
            "volume": m.volume, "data": json.dumps(d, separators=(",", ":"), default=str)}


async def backfill_prices(n: int = 40) -> None:
    """Last trade from each market's own token history for markets the program-wide scan hasn't priced."""
    now = time.time()
    todo = [m for m in w._markets.values() if m["yes_mint"] not in w._last and now - m.get("px_checked", 0) > 1800][:n]
    sem = asyncio.Semaphore(6)

    async def one(m: dict) -> None:
        async with sem:
            try:
                await w._price_for(m)
            except Exception:  # noqa: BLE001
                pass
    if todo:
        await asyncio.gather(*(one(m) for m in todo))


def write(markets: list, live: dict, open_ids: set[str]) -> tuple[int, int]:
    rows = [_row(m) for m in markets if m.accepting_orders and m.extra.get("yes_mint")]
    changed = []
    for r in rows:
        h = hashlib.sha1(r["data"].encode()).hexdigest()
        if _hashes.get(r["id"]) != h:
            changed.append(r)
            _hashes[r["id"]] = h
    # Remove only markets that are gone on-chain (account closed = settled) or past their close time.
    closed_now = {m.id for m in markets if not m.accepting_orders}
    gone = [k for k in list(_hashes) if k not in open_ids or k in closed_now]
    with SessionLocal() as db:
        now_ = datetime.now(timezone.utc)
        ins = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
        for i in range(0, len(changed), 400):
            chunk = [{**r, "updated_at": now_} for r in changed[i:i + 400]]
            stmt = ins(MarketCache).values(chunk)
            stmt = stmt.on_conflict_do_update(index_elements=["id"], set_={k: getattr(stmt.excluded, k) for k in chunk[0] if k != "id"})
            db.execute(stmt)
        if gone:
            db.execute(delete(MarketCache).where(MarketCache.id.in_(gone)))
            for k in gone:
                _hashes.pop(k, None)
        for sym, v in live.items():
            obj = db.get(LivePrice, sym)
            if obj is None:
                db.add(LivePrice(sym=sym, price=v["price"], publish_time=v["publish_time"], source=v["source"]))
            elif obj.publish_time != v["publish_time"]:
                obj.price, obj.publish_time = v["price"], v["publish_time"]
        kv = db.get(KV, "indexer") or KV(key="indexer", value="")
        kv.value = json.dumps({"at": int(time.time()), "markets": len(rows)})
        db.merge(kv)
        db.commit()
    return len(changed), len(gone)


async def main() -> None:
    init_db()
    w.budget.update({"uri": 5.0, "tx_first": 20.0, "tx": 5.0, "uri_batch": 200, "meta_batch": 1500})
    # Warm the change-detector from what's already stored, so a restart doesn't rewrite everything.
    with SessionLocal() as db:
        for mid, data in db.execute(select(MarketCache.id, MarketCache.data)):
            _hashes[mid] = hashlib.sha1(data.encode()).hexdigest()
    while True:
        t0 = time.monotonic()
        try:
            w._refreshed = 0.0
            await w.refresh()
            t1 = time.monotonic()
            try:
                await asyncio.wait_for(backfill_prices(16), timeout=6)
            except asyncio.TimeoutError:
                pass
            t2 = time.monotonic()
            ms = [w._to_market(a, m) for a, m in list(w._markets.items())]
            changed, gone = await asyncio.to_thread(write, ms, w.pyth_live, set(w._all))
            log_event(log, "cycle", markets=len(ms), changed=changed, removed=gone, priced=sum(1 for m in ms if m.outcomes[0].price is not None),
                      scan_s=round(t1 - t0, 1), backfill_s=round(t2 - t1, 1), write_s=round(time.monotonic() - t2, 1), s=round(time.monotonic() - t0, 1))
        except Exception as e:  # noqa: BLE001
            log.exception("cycle failed: %s", e)
        await asyncio.sleep(max(1.0, INTERVAL - (time.monotonic() - t0)))


if __name__ == "__main__":
    asyncio.run(main())
