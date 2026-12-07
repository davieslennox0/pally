"""Devnet end-to-end: faucet -> create_offer -> accept_offer -> keeper settles at a band edge (real World price).

Two throwaway test wallets claim pUSDC from the live faucet endpoint, the maker opens LONG 3x $10 at entry 6000 on a
market whose live YES mid sits below 4000 (the band's lower edge), the taker accepts, and the running pally-keeper
should settle BandTouched within seconds. Prints explorer links for every step.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from solders.keypair import Keypair  # noqa: E402
from solders.pubkey import Pubkey  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.lev import chain as C  # noqa: E402
from app.models import MarketCache  # noqa: E402

KEYS = Path.home() / ".config/solana"
SITE = "https://pally-alpha.vercel.app"
X = lambda sig: f"https://explorer.solana.com/tx/{sig}?cluster=devnet"  # noqa: E731


def wallet(name: str) -> Keypair:
    p = KEYS / name
    if not p.exists():
        p.write_text(json.dumps(list(bytes(Keypair()))))
        p.chmod(0o600)
    return C.load_keypair(str(p))


def pick_market() -> dict:
    with SessionLocal() as db:
        rows = [json.loads(d) for d in db.scalars(select(MarketCache.data))]
    best = None
    for m in rows:
        e = m["extra"]
        yb, ya = e.get("yes_bid"), e.get("yes_ask")
        if e.get("updown_asset") or yb is None or ya is None or not m.get("accepting_orders"):
            continue
        mid = (yb + ya) / 2
        if 0.18 <= mid <= 0.33 and ya - yb < 0.06 and (best is None or m["volume"] > best["volume"]):
            best = m
    if not best:
        raise SystemExit("no suitable market (YES mid 18-33c with a tight spread)")
    return best


def main() -> None:
    rpc = C.Rpc()
    mint = Pubkey.from_string(settings.LEV_MINT)
    maker, taker = wallet("pally-test-maker.json"), wallet("pally-test-taker.json")
    print("maker", maker.pubkey(), "| taker", taker.pubkey())
    for w in (maker, taker):
        r = httpx.post(f"{SITE}/api/devnet/faucet", json={"wallet": str(w.pubkey())}, timeout=60)
        print("faucet", str(w.pubkey())[:8], r.status_code, r.json().get("explorer") or r.json().get("detail"))
    time.sleep(3)

    m = pick_market()
    e = m["extra"]
    mid_bps = round((e["yes_bid"] + e["yes_ask"]) / 2 * 10_000)
    print(f"market: {m['question']} ({e.get('ticker')}) | live YES mid {mid_bps} bps")

    nonce = int(time.time())
    contract = C.contract_pda(maker.pubkey(), nonce)
    now = int(time.time())
    create = C.ix("create_offer", {"maker": maker.pubkey(), "contract": contract, "vault": C.vault_pda(contract),
                                   "maker_token": C.ata(maker.pubkey(), mint), "collateral_mint": mint,
                                   "market_ledger": Pubkey.from_string(m["id"]), "yes_mint": Pubkey.from_string(e["yes_mint"])},
                  nonce, C.SIDE["long"], 6000, 3, 10_000_000, now + 600, now + 3600)
    s1 = rpc.send([create], maker)
    print("1. create_offer  LONG 3x $10 @6000 (band 4000-8000):", X(s1))
    accept = C.ix("accept_offer", {"taker": taker.pubkey(), "contract": contract, "vault": C.vault_pda(contract),
                                   "taker_token": C.ata(taker.pubkey(), mint)})
    s2 = rpc.send([accept], taker)
    print("2. accept_offer  taker locks $10:", X(s2))

    t0 = time.time()
    while time.time() - t0 < 90:
        if rpc.call("getAccountInfo", [str(contract), {"encoding": "base64"}])["value"] is None:
            break
        time.sleep(3)
    else:
        raise SystemExit("keeper did not settle within 90s (check pm2 logs pally-keeper)")
    print(f"   contract closed after {time.time() - t0:.0f}s")
    time.sleep(8)                                           # let the chain indexer pick up the settlement
    st = httpx.get(f"{SITE}/api/devnet/leverage", timeout=30).json()
    row = next((o for o in st["offers"] if o["contract"] == str(contract)), None)
    s = (row or {}).get("settlement")
    if s:
        print(f"3. keeper settle  {s['reason']} at {s['price_bps']} bps -> long ${s['long_payout']}, short ${s['short_payout']}:", X(s["sig"]))
    else:
        print("3. settled on-chain; chain indexer has not recorded it yet")
    print("contract:", f"https://explorer.solana.com/address/{contract}?cluster=devnet")


if __name__ == "__main__":
    main()
