"""pally-mm: the "Pally House" counterparty bot. Devnet only (refuses to start on any other cluster).

Every 5s:
  - Quotes LONG and SHORT, 3x, $5, on the top 10 eligible World markets at the current mid (offer window 2 min).
    An offer is cancelled and re-created (one transaction) when the mark moves > 25% of the band half-width
    from its entry, or every 60s. Offers on markets that drop out of the top 10 are cancelled.
  - Auto-fades user offers that are not stale, fit the exposure caps, and are 10-30s old (friends get first chance).
  - Exposure caps on the house wallet's locked margin: $30 per market, $250 total.
  - Every 60s logs realised PnL and exposure (also stored in KV "house_pnl").
"""
from __future__ import annotations

import hashlib
import json
import logging
import sys
import time
from datetime import datetime, timezone

from solders.pubkey import Pubkey
from sqlalchemy import select

from ..config import settings
from ..db import SessionLocal
from ..logs import log_event, setup_logging
from ..models import KV, LevContract, LevOffer, LevSettlement, MarketCache
from . import chain as C
from . import mark as M

setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally.mm")
DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
LEVERAGE, QUOTE = 3, 5_000_000                   # 3x, $5 margin
OFFER_S, REFRESH_S = 120, 60
TOP_N = 10
CAP_MARKET, CAP_TOTAL = 30_000_000, 250_000_000
MAX_TERM_S = 3 * 24 * 3600


def eligible_markets() -> list[dict]:
    now = time.time()
    with SessionLocal() as db:
        rows = [json.loads(d) for d in db.scalars(select(MarketCache.data))]
    out = []
    for m in rows:
        e = m.get("extra", {})
        yb, ya = e.get("yes_bid"), e.get("yes_ask")
        if not m.get("accepting_orders") or e.get("updown_asset") or yb is None or ya is None or not e.get("yes_mint"):
            continue
        mid = (yb + ya) / 2
        if not (0.15 <= mid <= 0.85) or ya - yb > 0.05:
            continue
        try:
            close = datetime.fromisoformat(str(m.get("end_date")).replace("Z", "+00:00")).timestamp()
        except ValueError:
            continue
        if close < now + 86_400:
            continue
        m["_close"] = close
        out.append(m)
    out.sort(key=lambda m: (m.get("volume_24h") or 0, m.get("volume") or 0), reverse=True)
    return out[:TOP_N]


class House:
    def __init__(self) -> None:
        self.kp = C.load_keypair(settings.LEV_HOUSE_KEY)
        self.me = str(self.kp.pubkey())
        self.mint = Pubkey.from_string(settings.LEV_MINT)
        self.rpc = C.Rpc()
        self.targets: list[dict] = []
        self.targets_at = 0.0
        self.tried: dict[str, float] = {}
        self.pnl_at = 0.0
        self.nonce = time.time_ns() // 1000

    # ------------------------------------------------------------ instructions
    def cancel_ix(self, contract: str):  # noqa: ANN201
        c = Pubkey.from_string(contract)
        return C.ix("cancel_offer", {"caller": self.kp.pubkey(), "contract": c, "vault": C.vault_pda(c),
                                     "maker": self.kp.pubkey(), "maker_token": C.ata(self.kp.pubkey(), self.mint)})

    def create_ix(self, m: dict, side: str, entry: int):  # noqa: ANN201
        self.nonce += 1
        now = int(time.time())
        contract = C.contract_pda(self.kp.pubkey(), self.nonce)
        expiry = int(min(m["_close"] - 3600, now + MAX_TERM_S))
        return C.ix("create_offer", {"maker": self.kp.pubkey(), "contract": contract, "vault": C.vault_pda(contract),
                                     "maker_token": C.ata(self.kp.pubkey(), self.mint), "collateral_mint": self.mint,
                                     "market_ledger": Pubkey.from_string(m["id"]), "yes_mint": Pubkey.from_string(m["extra"]["yes_mint"])},
                    self.nonce, C.SIDE[side], entry, LEVERAGE, QUOTE, now + OFFER_S, expiry), str(contract)

    def send(self, what: str, ixs: list, **kw) -> str | None:  # noqa: ANN003
        try:
            sig = self.rpc.send(ixs, self.kp)
            log_event(log, what, sig=sig, **kw)
            return sig
        except Exception as e:  # noqa: BLE001
            log_event(log, f"{what} failed", logging.WARNING, error=str(e)[:240], **kw)
            return None

    # ------------------------------------------------------------ exposure
    def exposure(self, contracts: list[tuple[str, dict]]) -> dict[str, int]:
        exp: dict[str, int] = {}
        for _, k in contracts:
            amt = 0
            if k["maker"] == self.me and k["state"] in ("open", "matched"):
                amt = k["maker_margin"]
            elif k["taker"] == self.me and k["state"] == "matched":
                amt = k["taker_margin"]
            if amt:
                exp[k["market_ledger"]] = exp.get(k["market_ledger"], 0) + amt
        return exp

    def fits(self, exp: dict[str, int], ledger: str, amt: int) -> bool:
        return exp.get(ledger, 0) + amt <= CAP_MARKET and sum(exp.values()) + amt <= CAP_TOTAL

    # ------------------------------------------------------------ loop
    def tick(self) -> None:
        now = time.time()
        if now - self.targets_at > 60:
            self.targets, self.targets_at = eligible_markets(), now
        contracts = self.rpc.contracts()
        exp = self.exposure(contracts)
        mine: dict[tuple[str, str], list[tuple[str, dict]]] = {}
        for pk, k in contracts:
            if k["maker"] == self.me and k["state"] == "open":
                mine.setdefault((k["market_ledger"], k["maker_side"]), []).append((pk, k))
        target_ids = {m["id"] for m in self.targets}

        # offers on markets no longer quoted, duplicates, and expired ones: cancel
        for (ledger, side), lst in mine.items():
            lst.sort(key=lambda x: x[1]["offer_expiry_ts"], reverse=True)
            drop = lst if ledger not in target_ids else lst[1:] + [x for x in lst[:1] if now >= x[1]["offer_expiry_ts"] - 3]
            for pk, k in drop:
                if self.send("house cancel", [self.cancel_ix(pk)], contract=pk, market=ledger, side=side):
                    exp[ledger] = exp.get(ledger, 0) - k["maker_margin"]
                lst.remove((pk, k))

        # quote both sides on each target market
        for m in self.targets:
            mk = M.mid(m["id"], max_age=10, m=m)
            for side in ("long", "short"):
                cur = (mine.get((m["id"], side)) or [None])[0]
                if mk is None or not (M.MIN_ENTRY <= mk <= M.MAX_ENTRY):
                    if cur:
                        self.send("house cancel", [self.cancel_ix(cur[0])], contract=cur[0], reason="no price")
                    continue
                if cur:
                    pk, k = cur
                    age = now - (k["offer_expiry_ts"] - OFFER_S)
                    drift = abs(k["entry_bps"] - mk) > M.STALE_FRACTION * M.half_width(side, k["entry_bps"], LEVERAGE)
                    if age < REFRESH_S and not drift:
                        continue
                    ix, new = self.create_ix(m, side, mk)
                    self.send("house requote", [self.cancel_ix(pk), ix], old=pk, contract=new, market=m["question"][:60],
                              side=side, entry_bps=mk, why="drift" if drift else "60s")
                elif self.fits(exp, m["id"], QUOTE):
                    ix, new = self.create_ix(m, side, mk)
                    if self.send("house quote", [ix], contract=new, market=m["question"][:60], side=side, entry_bps=mk):
                        exp[m["id"]] = exp.get(m["id"], 0) + QUOTE

        self.auto_fade(contracts, exp, now)
        if now - self.pnl_at > 60:
            self.pnl_at = now
            self.report(contracts, exp)

    def auto_fade(self, contracts: list[tuple[str, dict]], exp: dict[str, int], now: float) -> None:
        users = [(pk, k) for pk, k in contracts if k["state"] == "open" and k["maker"] != self.me]
        if not users:
            return
        with SessionLocal() as db:
            created = {o.contract: o.created_at for o in db.scalars(select(LevOffer).where(LevOffer.contract.in_([pk for pk, _ in users])))}
        for pk, k in users:
            at = created.get(pk)
            if at is None or now - self.tried.get(pk, 0) < 30:
                continue
            delay = 10 + hashlib.sha256(pk.encode()).digest()[0] % 21          # 10-30s, fixed per offer
            age = now - at.replace(tzinfo=at.tzinfo or timezone.utc).timestamp()
            if age < delay or k["offer_expiry_ts"] - now < 5:
                continue
            mk = M.mid(k["market_ledger"], max_age=3)
            if M.is_stale(k["maker_side"], k["entry_bps"], k["leverage"], mk):
                continue
            if not self.fits(exp, k["market_ledger"], k["taker_margin"]):
                log_event(log, "house skip (cap)", contract=pk, taker_margin=k["taker_margin"] / 1e6)
                self.tried[pk] = now
                continue
            self.tried[pk] = now
            c = Pubkey.from_string(pk)
            ix = C.ix("accept_offer", {"taker": self.kp.pubkey(), "contract": c, "vault": C.vault_pda(c),
                                       "taker_token": C.ata(self.kp.pubkey(), self.mint)})
            if self.send("house fade", [ix], contract=pk, maker=k["maker"], maker_side=k["maker_side"], entry_bps=k["entry_bps"],
                         mark_bps=mk, delay_s=delay, taker_margin=k["taker_margin"] / 1e6):
                exp[k["market_ledger"]] = exp.get(k["market_ledger"], 0) + k["taker_margin"]

    def report(self, contracts: list[tuple[str, dict]], exp: dict[str, int]) -> None:
        with SessionLocal() as db:
            offers = {o.contract: o for o in db.scalars(select(LevOffer))}
            takers = {c.contract: c.taker for c in db.scalars(select(LevContract))}
            pnl, n = 0, 0
            for s in db.scalars(select(LevSettlement)):
                o = offers.get(s.contract)
                if not o:
                    continue
                if o.maker == self.me:
                    side, margin = o.maker_side, o.maker_margin
                elif takers.get(s.contract) == self.me:
                    side, margin = ("short" if o.maker_side == "long" else "long"), o.taker_margin
                else:
                    continue
                pnl += (s.long_payout if side == "long" else s.short_payout) - margin
                n += 1
            try:
                bal = int(self.rpc.call("getTokenAccountBalance", [str(C.ata(self.kp.pubkey(), self.mint))])["value"]["amount"])
            except Exception:  # noqa: BLE001
                bal = -1
            summary = {"realised_pnl": pnl / 1e6, "settled": n, "open_offers": sum(1 for _, k in contracts if k["maker"] == self.me and k["state"] == "open"),
                       "matched": sum(1 for _, k in contracts if self.me in (k["maker"], k["taker"]) and k["state"] == "matched"),
                       "exposure": sum(exp.values()) / 1e6, "pusdc": bal / 1e6, "at": int(time.time())}
            db.merge(KV(key="house_pnl", value=json.dumps(summary)))
            db.commit()
        log_event(log, "house pnl", **summary)


def main() -> None:
    if settings.LEV_CLUSTER != "devnet":
        log.error("pally-mm is devnet only (LEV_CLUSTER=%s); refusing to start", settings.LEV_CLUSTER)
        sys.exit(1)
    genesis = C.Rpc().call("getGenesisHash", [])
    if genesis != DEVNET_GENESIS:
        log.error("RPC is not devnet (genesis %s); refusing to start", genesis)
        sys.exit(1)
    h = House()
    log_event(log, "Pally House start", wallet=h.me, leverage=LEVERAGE, quote=QUOTE / 1e6, markets=TOP_N)
    while True:
        t0 = time.monotonic()
        try:
            h.tick()
        except Exception as e:  # noqa: BLE001
            log.warning("mm loop: %s", str(e)[:300])
        time.sleep(max(0.5, 5 - (time.monotonic() - t0)))


if __name__ == "__main__":
    main()
