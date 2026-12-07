"""Devnet end-to-end through the live API:
user opens LONG 3x at the live World mid (POST /api/devnet/lev/create, signed locally, POST /lev/submit)
-> Pally House (pally-mm) fades it after its 10-30s delay -> the keeper settles at the band's upper edge via the
devnet-only price override -> payout. Prints explorer links for every step.
"""
from __future__ import annotations

import base64
import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from solders.pubkey import Pubkey  # noqa: E402
from solders.transaction import Transaction  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.lev import chain as C  # noqa: E402
from app.lev.house import eligible_markets  # noqa: E402
from app.models import KV  # noqa: E402

SITE = "https://pally-alpha.vercel.app"
KEYS = Path.home() / ".config/solana"
X = lambda sig: f"https://explorer.solana.com/tx/{sig}?cluster=devnet"  # noqa: E731


def pusdc(rpc: C.Rpc, owner: Pubkey) -> float:
    return int(rpc.call("getTokenAccountBalance", [str(C.ata(owner, Pubkey.from_string(settings.LEV_MINT)))])["value"]["amount"]) / 1e6


def set_override(contract: str, bps: int | None) -> None:
    with SessionLocal() as db:
        kv = db.get(KV, "lev_price_override")
        cur = json.loads(kv.value) if kv else {}
        if bps is None:
            cur.pop(contract, None)
        else:
            cur[contract] = bps
        db.merge(KV(key="lev_price_override", value=json.dumps(cur)))
        db.commit()


def main() -> None:
    rpc = C.Rpc()
    user = C.load_keypair(str(KEYS / "pally-test-maker.json"))
    house = Pubkey.from_string(settings.LEV_HOUSE)
    http = httpx.Client(timeout=60)
    book = http.get(f"{SITE}/api/devnet/leverage").json()
    house_open = [o for o in book["book"] if o["maker_label"] == "Pally House"]
    print(f"Pally House quotes on the book: {len(house_open)}; e.g. {X(house_open[0]['created_sig']) if house_open else '-'}")
    before_u, before_h = pusdc(rpc, user.pubkey()), pusdc(rpc, house)

    m = eligible_markets()[0]
    r = http.post(f"{SITE}/api/devnet/lev/create", json={"wallet": str(user.pubkey()), "market": m["id"], "side": "long", "leverage": 3, "margin": 5})
    r.raise_for_status()
    q = r.json()
    print(f"market: {m['question']} | entry = live mid {q['entry_bps']} bps | band {q['lower_bps']}-{q['upper_bps']}")
    tx = Transaction.from_bytes(base64.b64decode(q["tx"]))
    tx.sign([user], tx.message.recent_blockhash)
    s = http.post(f"{SITE}/api/devnet/lev/submit", json={"tx": base64.b64encode(bytes(tx)).decode()})
    s.raise_for_status()
    t_created = time.time()
    print("1. user create_offer LONG 3x $5 at live mid:", s.json()["explorer"])

    contract = q["contract"]
    k = None
    while time.time() - t_created < 90:
        k = C.get_contract(rpc, contract)
        if k and k["state"] == "matched":
            break
        time.sleep(2)
    if not k or k["state"] != "matched":
        raise SystemExit("house did not fade within 90s (pm2 logs pally-mm)")
    sigs = rpc.call("getSignaturesForAddress", [contract, {"limit": 5}])
    accept_sig = next(x["signature"] for x in sigs if x["signature"] != s.json()["sig"])
    print(f"2. Pally House fades after {time.time() - t_created:.0f}s (taker = house: {k['taker'] == str(house)}):", X(accept_sig))

    set_override(contract, k["upper_bps"])
    t0 = time.time()
    while time.time() - t0 < 60 and C.get_contract(rpc, contract):
        time.sleep(2)
    set_override(contract, None)
    time.sleep(8)
    row = next((o for o in http.get(f"{SITE}/api/devnet/leverage").json()["offers"] if o["contract"] == contract), {})
    st = row.get("settlement")
    if st:
        print(f"3. keeper settle (devnet override at upper edge {k['upper_bps']}): {st['reason']} -> long ${st['long_payout']}, short ${st['short_payout']}:", X(st["sig"]))
    print(f"4. payout: user pUSDC {before_u} -> {pusdc(rpc, user.pubkey())} | house {before_h} -> {pusdc(rpc, house)}")
    print("contract:", f"https://explorer.solana.com/address/{contract}?cluster=devnet")


if __name__ == "__main__":
    main()
