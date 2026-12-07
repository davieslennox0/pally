"""pally-keeper (devnet): every 5s,
  - settle matched leverage contracts from World's live mark price,
  - cancel open offers whose offer window has passed (refunds the maker; the program allows anyone after expiry).

Settlement rules per Matched contract:
  - market resolved on World (gone from the live catalog + determine_outcome on mainnet) -> Resolved at 0 / 10000,
  - now >= expiry -> Expired at the mark (or entry if no price),
  - mark <= lower or mark >= upper -> BandTouched at the mark.
Every transaction signature is logged. The program enforces the rules; the keeper only reports the price.
Devnet-only test hook: a price override per contract, from LEV_PRICE_OVERRIDE="contract:bps" or KV "lev_price_override"
({"contract": bps}); ignored unless LEV_CLUSTER=devnet.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time

from solders.pubkey import Pubkey

from ..adapters.world_chain import world_chain
from ..config import settings
from ..db import SessionLocal
from ..logs import log_event, setup_logging
from ..models import KV
from . import chain as C
from . import mark as M

setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally.keeper")
_resolved: dict[str, tuple[str | None, float]] = {}  # market ledger -> (YES/NO/None, checked at)
_cancel_failed: dict[str, float] = {}


def resolution(ledger: str) -> str | None:
    """World result once the market is no longer in the live catalog (checked at most every 60s)."""
    if M.market(ledger):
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


def overrides() -> dict[str, int]:
    if settings.LEV_CLUSTER != "devnet":
        return {}
    out: dict[str, int] = {}
    for item in (settings.LEV_PRICE_OVERRIDE or "").split(","):
        c, _, bps = item.partition(":")
        if c.strip() and bps.strip().isdigit():
            out[c.strip()] = int(bps)
    with SessionLocal() as db:
        kv = db.get(KV, "lev_price_override")
    if kv:
        try:
            out.update({k: int(v) for k, v in json.loads(kv.value).items()})
        except (ValueError, AttributeError):
            pass
    return out


def decide(k: dict, contract: str, forced: dict[str, int]) -> tuple[int, str] | None:
    if contract in forced:
        p = forced[contract]
        return p, ("resolved" if p in (0, 10_000) else "band_touched")
    res = resolution(k["market_ledger"])
    if res:
        return (10_000 if res == "YES" else 0), "resolved"
    mid = M.mid(k["market_ledger"], max_age=4)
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


def cancel_ix(caller: Pubkey, contract: str, maker: str):  # noqa: ANN201
    mint, c, mk = Pubkey.from_string(settings.LEV_MINT), Pubkey.from_string(contract), Pubkey.from_string(maker)
    return C.ix("cancel_offer", {"caller": caller, "contract": c, "vault": C.vault_pda(c), "maker": mk, "maker_token": C.ata(mk, mint)})


def main() -> None:
    keeper = C.load_keypair(settings.LEV_KEEPER_KEY)
    rpc = C.Rpc()
    log_event(log, "keeper start", keeper=str(keeper.pubkey()), program=str(C.PROGRAM_ID), cluster=settings.LEV_CLUSTER)
    while True:
        t0 = time.monotonic()
        try:
            allc = rpc.contracts()
            forced = overrides()
            now = time.time()
            for pk, k in allc:
                if k["state"] == "matched" and k["taker"]:
                    d = decide(k, pk, forced)
                    if not d:
                        continue
                    price, reason = d
                    try:
                        sig = settle(rpc, keeper, pk, k, price, reason)
                        log_event(log, "settled", contract=pk, price_bps=price, reason=reason, sig=sig,
                                  explorer=f"https://explorer.solana.com/tx/{sig}?cluster={settings.LEV_CLUSTER}")
                    except Exception as e:  # noqa: BLE001
                        log_event(log, "settle failed", logging.WARNING, contract=pk, price_bps=price, reason=reason, error=str(e)[:300])
                elif k["state"] == "open" and now >= k["offer_expiry_ts"] + 2 and now - _cancel_failed.get(pk, 0) > 60:
                    try:
                        sig = rpc.send([cancel_ix(keeper.pubkey(), pk, k["maker"])], keeper)
                        log_event(log, "expired offer cancelled", contract=pk, maker=k["maker"], sig=sig)
                    except Exception as e:  # noqa: BLE001
                        _cancel_failed[pk] = now
                        log_event(log, "cancel failed", logging.WARNING, contract=pk, error=str(e)[:200])
        except Exception as e:  # noqa: BLE001
            log.warning("keeper loop: %s", str(e)[:300])
        time.sleep(max(0.5, 5 - (time.monotonic() - t0)))


if __name__ == "__main__":
    main()
