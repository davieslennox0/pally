"""pally-keeper (devnet): every 5s, settle matched leverage contracts from World's live price.

For each Matched contract:
  - price = World order book mid for the contract's market (fetched live; skipped if older than 30s),
  - market resolved on World (account closed + determine_outcome on mainnet) -> settle Resolved at 0 / 10000,
  - now >= expiry -> settle Expired at the mid (or entry if no price),
  - mid <= lower or mid >= upper -> settle BandTouched at the mid.
Every transaction signature is logged. The program enforces the rules; the keeper only reports the price.
Devnet-only test hook: LEV_PRICE_OVERRIDE="contract:bps" forces a price for one contract (ignored on other clusters).
"""
from __future__ import annotations

import asyncio
import json
import logging
import time

import httpx
from solders.pubkey import Pubkey
from sqlalchemy import select

from ..adapters.world_chain import world_chain
from ..config import settings
from ..db import SessionLocal
from ..logs import log_event, setup_logging
from ..models import MarketCache
from .. import world_api
from . import chain as C

setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally.keeper")
STALE_S = 30
_last_price: dict[str, tuple[int, float]] = {}       # market ledger -> (mid bps, fetched at)
_resolved: dict[str, tuple[str | None, float]] = {}  # market ledger -> (YES/NO/None, checked at)


def market_info(ledger: str) -> dict | None:
    with SessionLocal() as db:
        row = db.scalar(select(MarketCache.data).where(MarketCache.id == ledger))
    return json.loads(row) if row else None


def live_mid(ledger: str, http: httpx.Client) -> int | None:
    """YES mid in bps from World's order book, fetched now; falls back to the last good price if < 30s old."""
    m = market_info(ledger)
    ticker = (m or {}).get("extra", {}).get("ticker") or (m or {}).get("slug")
    if ticker:
        try:
            r = http.get(f"{world_api.API}/market/{ticker}/orderbook", headers=world_api.headers(), timeout=10)
            if r.status_code == 200:
                y = r.json().get("yes") or {}
                bid, ask = y.get("bid"), y.get("ask")
                vals = [float(v) for v in (bid, ask) if v is not None]
                if vals:
                    mid = round(sum(vals) / len(vals) * 10_000)
                    _last_price[ledger] = (mid, time.time())
                    return mid
        except (httpx.HTTPError, ValueError):
            pass
    last = _last_price.get(ledger)
    return last[0] if last and time.time() - last[1] <= STALE_S else None


def resolution(ledger: str) -> str | None:
    """World result once the market is no longer in the live catalog (checked at most every 60s)."""
    if market_info(ledger):
        return None
    hit = _resolved.get(ledger)
    if hit and time.time() - hit[1] < 60:
        return hit[0]
    try:
        res = asyncio.run(world_chain.resolution(ledger))
    except Exception as e:  # noqa: BLE001
        log.warning("resolution check %s failed: %s", ledger[:8], e)
        res = None
    _resolved[ledger] = (res, time.time())
    return res


def override_for(contract: str) -> int | None:
    if settings.LEV_CLUSTER != "devnet" or not settings.LEV_PRICE_OVERRIDE:
        return None
    for item in settings.LEV_PRICE_OVERRIDE.split(","):
        c, _, bps = item.partition(":")
        if c.strip() == contract and bps.strip().isdigit():
            return int(bps)
    return None


def decide(k: dict, contract: str, http: httpx.Client) -> tuple[int, str] | None:
    forced = override_for(contract)
    if forced is not None:
        reason = "resolved" if forced in (0, 10_000) else "band_touched"
        return forced, reason
    res = resolution(k["market_ledger"])
    if res:
        return (10_000 if res == "YES" else 0), "resolved"
    mid = live_mid(k["market_ledger"], http)
    if time.time() >= k["expiry_ts"]:
        return (mid if mid is not None else k["entry_bps"]), "expired"
    if mid is None:
        return None
    if mid <= k["lower_bps"] or mid >= k["upper_bps"]:
        return mid, "band_touched"
    return None


def settle(rpc: C.Rpc, keeper, contract: str, k: dict, price: int, reason: str) -> str:  # noqa: ANN001
    mint, treasury = Pubkey.from_string(settings.LEV_MINT), Pubkey.from_string(settings.LEV_TREASURY)
    maker, taker = Pubkey.from_string(k["maker"]), Pubkey.from_string(k["taker"])
    c = Pubkey.from_string(contract)
    accts = {"keeper": keeper.pubkey(), "contract": c, "vault": C.vault_pda(c), "maker": maker,
             "maker_token": C.ata(maker, mint), "taker_token": C.ata(taker, mint), "treasury_token": C.ata(treasury, mint)}
    return rpc.send([C.ix("settle", accts, max(0, min(10_000, price)), C.REASON[reason])], keeper)


def main() -> None:
    keeper = C.load_keypair(settings.LEV_KEEPER_KEY)
    rpc = C.Rpc()
    http = httpx.Client()
    log_event(log, "keeper start", keeper=str(keeper.pubkey()), program=str(C.PROGRAM_ID), cluster=settings.LEV_CLUSTER)
    while True:
        t0 = time.monotonic()
        try:
            matched = [(pk, k) for pk, k in rpc.contracts() if k["state"] == "matched" and k["taker"]]
            for pk, k in matched:
                d = decide(k, pk, http)
                if not d:
                    continue
                price, reason = d
                try:
                    sig = settle(rpc, keeper, pk, k, price, reason)
                    log_event(log, "settled", contract=pk, price_bps=price, reason=reason, sig=sig,
                              explorer=f"https://explorer.solana.com/tx/{sig}?cluster={settings.LEV_CLUSTER}")
                except Exception as e:  # noqa: BLE001
                    log_event(log, "settle failed", logging.WARNING, contract=pk, price_bps=price, reason=reason, error=str(e)[:300])
        except Exception as e:  # noqa: BLE001
            log.warning("keeper loop: %s", str(e)[:300])
        time.sleep(max(0.5, 5 - (time.monotonic() - t0)))


if __name__ == "__main__":
    main()
