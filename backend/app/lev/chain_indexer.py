"""pally-chain-indexer (devnet): program events -> Postgres (lev_offers, lev_contracts, lev_settlements).

On start it backfills the program's history (getSignaturesForAddress, oldest first); then it polls for new
signatures every 5s. Events are decoded from the transaction logs ("Program data: …"). Idempotent upserts.
Each loop it also refreshes mark_bps / stale on open offers (stale = |entry - mark| > 25% of the band half-width);
stale offers are hidden from books and can't be faded.
"""
from __future__ import annotations

import json
import logging
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from ..config import settings
from ..db import SessionLocal, init_db
from ..logs import log_event, setup_logging
from ..models import KV, LevContract, LevOffer, LevSettlement
from . import chain as C
from . import mark as M

setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally.chain_indexer")
CURSOR_KEY = "lev_cursor"


def new_signatures(rpc: C.Rpc, until: str | None) -> list[dict]:
    """All signatures newer than `until`, oldest first."""
    out, before = [], None
    for _ in range(50):
        params: dict = {"limit": 1000}
        if before:
            params["before"] = before
        if until:
            params["until"] = until
        page = rpc.call("getSignaturesForAddress", [str(C.PROGRAM_ID), params])
        if not page:
            break
        out += page
        before = page[-1]["signature"]
        if len(page) < 1000:
            break
    return list(reversed(out))


def apply(name: str, ev: dict, sig: str, ts: int | None) -> None:
    at = datetime.fromtimestamp(ts, tz=timezone.utc) if ts else datetime.now(timezone.utc)
    with SessionLocal() as db:
        if name == "OfferCreated":
            row = db.get(LevOffer, ev["contract"]) or LevOffer(contract=ev["contract"])
            for k in ("maker", "maker_side", "market_ledger", "entry_bps", "leverage", "contracts", "maker_margin", "taker_margin",
                      "lower_bps", "upper_bps", "offer_expiry_ts", "expiry_ts"):
                setattr(row, k, ev[k])
            row.created_sig, row.created_at = sig, at
            row.state = row.state or "open"
            db.merge(row)
        elif name == "OfferAccepted":
            db.merge(LevContract(contract=ev["contract"], taker=ev["taker"], accepted_sig=sig, accepted_at=at))
            if (o := db.get(LevOffer, ev["contract"])):
                o.state = "matched"
        elif name == "OfferCancelled":
            if (o := db.get(LevOffer, ev["contract"])):
                o.state = "cancelled"
        elif name == "ContractSettled":
            db.merge(LevSettlement(contract=ev["contract"], price_bps=ev["price_bps"], reason=ev["reason"], long_payout=ev["long_payout"],
                                   short_payout=ev["short_payout"], dust=ev["dust"], sig=sig, settled_at=at))
            if (o := db.get(LevOffer, ev["contract"])):
                o.state = "settled"
        db.commit()


def process(rpc: C.Rpc, sigs: list[dict]) -> str | None:
    last = None
    for s in sigs:
        last = s["signature"]
        if s.get("err"):
            continue
        tx = rpc.call("getTransaction", [s["signature"], {"encoding": "json", "maxSupportedTransactionVersion": 0, "commitment": "confirmed"}])
        if not tx:
            continue
        for name, ev in C.decode_events(tx["meta"].get("logMessages") or []):
            apply(name, ev, s["signature"], tx.get("blockTime"))
            log_event(log, "event", event=name, contract=ev["contract"], sig=s["signature"])
    return last


def refresh_stale() -> None:
    with SessionLocal() as db:
        rows = db.scalars(select(LevOffer).where(LevOffer.state == "open")).all()
        changed = 0
        for o in rows:
            mk = M.mid(o.market_ledger, max_age=8)
            st = M.is_stale(o.maker_side, o.entry_bps, o.leverage, mk)
            if o.mark_bps != mk or bool(o.stale) != st:
                o.mark_bps, o.stale = mk, st
                changed += 1
        if changed:
            db.commit()


_pruned_at = 0.0


def prune_house_quotes() -> None:
    """Pally House re-quotes every 60s; its cancelled quotes older than an hour carry no information. Drop them."""
    global _pruned_at
    if not settings.LEV_HOUSE or time.time() - _pruned_at < 600:
        return
    _pruned_at = time.time()
    cutoff = datetime.now(timezone.utc) - timedelta(hours=1)
    with SessionLocal() as db:
        n = db.execute(delete(LevOffer).where(LevOffer.maker == settings.LEV_HOUSE, LevOffer.state == "cancelled",
                                              LevOffer.created_at < cutoff)).rowcount
        db.commit()
    if n:
        log_event(log, "pruned house quotes", rows=n)


def main() -> None:
    init_db()
    rpc = C.Rpc()
    with SessionLocal() as db:
        kv = db.get(KV, CURSOR_KEY)
        cursor = json.loads(kv.value)["sig"] if kv else None
    log_event(log, "chain indexer start", program=str(C.PROGRAM_ID), cursor=cursor)
    while True:
        try:
            sigs = new_signatures(rpc, cursor)
            if sigs:
                last = process(rpc, sigs)
                if last:
                    cursor = last
                    with SessionLocal() as db:
                        db.merge(KV(key=CURSOR_KEY, value=json.dumps({"sig": cursor, "at": int(time.time())})))
                        db.commit()
        except Exception as e:  # noqa: BLE001
            log.warning("chain indexer loop: %s", str(e)[:300])
        try:
            refresh_stale()
            prune_house_quotes()
        except Exception as e:  # noqa: BLE001
            log.warning("stale refresh: %s", str(e)[:300])
        time.sleep(5)


if __name__ == "__main__":
    main()
