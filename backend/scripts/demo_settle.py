"""Demo-video helper (devnet only). Waits for the demo wallet's contract to be faded, then after DELAY seconds sets the
devnet keeper price override to the contract's band edge (upper for a long, lower for a short) so the keeper settles it
on camera. Removes the override once the contract is settled. Usage: python -m scripts.demo_settle <wallet> [delay_s]"""
import json
import sys
import time

import httpx

from app.config import settings
from app.db import SessionLocal
from app.models import KV

API = "https://pally-alpha.vercel.app/api/devnet"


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
    assert settings.LEV_CLUSTER == "devnet", "devnet only"
    wallet, delay = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 14.0
    seen = {r["contract"] for r in httpx.get(f"{API}/positions", params={"wallet": wallet}, timeout=20).json().get("positions", [])
            if r["state"] in ("matched", "settled")}
    print("watching", wallet, "ignoring", len(seen), "older contracts", flush=True)
    deadline = time.time() + 1800
    while time.time() < deadline:
        rows = httpx.get(f"{API}/positions", params={"wallet": wallet}, timeout=20).json().get("positions", [])
        new = [r for r in rows if r["state"] == "matched" and r["contract"] not in seen]
        if new:
            r = new[0]
            side = r["maker_side"] if r["maker"] == wallet else ("short" if r["maker_side"] == "long" else "long")
            edge = r["upper_bps"] if side == "long" else r["lower_bps"]
            print("matched", r["contract"], side, "edge", edge, "- override in", delay, "s", flush=True)
            time.sleep(delay)
            set_override(r["contract"], edge)
            print("override set", time.strftime("%H:%M:%S"), flush=True)
            for _ in range(120):
                time.sleep(2)
                o = httpx.get(f"{API}/offer/{r['contract']}", timeout=20).json()
                if o.get("state") == "settled":
                    print("settled", (o.get("settlement") or {}).get("sig"), flush=True)
                    break
            set_override(r["contract"], None)
            print("override removed", flush=True)
            return
        time.sleep(2)
    print("timed out")


if __name__ == "__main__":
    main()
