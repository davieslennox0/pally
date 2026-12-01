"""Print live World markets with YES/NO prices.

    .venv/bin/python scripts/world_markets.py [--category crypto] [--limit 20]
"""
from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.adapters.dflow import DFlowError, active_adapter  # noqa: E402
from app.adapters.world import WorldError  # noqa: E402
from app.config import settings  # noqa: E402

_UPDOWN = ("up or down", "updown", "up/down", " up ", "higher or lower")


def _c(p: float | None) -> str:
    return f"{p * 100:5.1f}¢" if p is not None else "   — "


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--category", default="all")
    ap.add_argument("--limit", type=int, default=20)
    a = ap.parse_args()
    try:
        markets = await active_adapter().list_markets(a.category, a.limit)
    except (WorldError, DFlowError) as e:
        print(f"[{settings.ADAPTER}] market feed unavailable: {e}", file=sys.stderr)
        return 1
    kind = "last traded" if markets and markets[0].extra.get("price_kind") == "last_traded" else "quote"
    print(f"[{settings.ADAPTER}] {len(markets)} markets · prices = {kind}")
    print(f"{'#':>2}  {'YES':>6} {'NO':>6}  {'cat':<8} {'closes':<20} question")
    for i, m in enumerate(markets, 1):
        y, n = m.outcomes[0].price, m.outcomes[1].price
        q = m.question
        ptb = m.extra.get("price_to_beat")
        if m.extra.get("updown_asset") or ptb is not None or any(w in f" {q.lower()} " for w in _UPDOWN):
            st, en = (m.extra.get("start_time") or "")[11:19], (m.end_date or "")[11:19]
            q += f" {st}-{en}  to beat: {f'${ptb:,.2f}' if ptb is not None else 'n/a'}"
        print(f"{i:>2}  {_c(y)} {_c(n)}  {m.extra['category']:<8} {(m.end_date or '')[:19]:<20} {q[:90]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
