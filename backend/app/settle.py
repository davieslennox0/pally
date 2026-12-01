"""Settle calls, copies' stats and friend-vs-friend challenges from World's on-chain result.

A market is due when its close time has passed or its account is gone from the open set (World closes the
account after paying out). The winner comes from World's `determine_outcome` (0 = NO, 10000 = YES).
Run by the indexer; the API never blocks on it.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Call, Fvf

log = logging.getLogger("pally.settle")


async def settle(db: Session, resolution, open_ids: set[str], budget: int = 12) -> int:  # noqa: ANN001
    """Returns how many markets were resolved this pass."""
    now = datetime.now(timezone.utc).isoformat()
    calls = db.scalars(select(Call).where(Call.status == "open")).all()
    fvfs = db.scalars(select(Fvf).where(Fvf.status.in_(["open", "matched"]))).all()
    due_ids: list[str] = []
    for c in calls:
        if (c.end_date and c.end_date < now) or (open_ids and c.market_id not in open_ids):
            due_ids.append(c.market_id)
    for f in fvfs:
        if open_ids and f.market_id not in open_ids:
            due_ids.append(f.market_id)
    done = 0
    for mid in list(dict.fromkeys(due_ids))[:budget]:
        try:
            winner = await resolution(mid)
        except Exception as e:  # noqa: BLE001
            log.warning("resolution %s failed: %s", mid, e)
            continue
        if not winner:
            continue
        for c in (c for c in calls if c.market_id == mid):
            won = c.side == winner
            c.status = "won" if won else "lost"
            c.pnl = round(c.amount / c.price - c.amount, 4) if won else -c.amount
        for f in (f for f in fvfs if f.market_id == mid):
            # matched: the creator's side decides; open (nobody took it): it simply closes
            f.status = ("yes_won" if winner == "YES" else "no_won") if f.status == "matched" else "closed"
        db.commit()
        done += 1
    return done
