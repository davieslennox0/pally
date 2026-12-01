"""Venue adapter interface. World adapters (world_chain, dflow, world) all return these shapes,
so routers, calls and cards stay venue-agnostic. Order signing is always client-side in the
user's own wallet; adapters only read public data and build unsigned orders.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Protocol


@dataclass
class Outcome:
    label: str
    side: str          # YES | NO  (LONG | SHORT for perps)
    asset_id: str      # venue trading id (CLOB token id / position id)
    price: float | None


@dataclass
class Market:
    venue: str
    id: str
    question: str
    slug: str | None
    image: str | None
    end_date: str | None
    volume: float
    volume_24h: float
    liquidity: float
    outcomes: list[Outcome]
    active: bool
    closed: bool
    accepting_orders: bool
    neg_risk: bool = False
    tick_size: float | None = None
    min_size: float | None = None
    version: str | None = None
    condition_id: str | None = None
    event_title: str | None = None
    resolved_outcome: str | None = None   # label of winning outcome once resolved
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class VenuePosition:
    """A live holding as reported by the venue (source of truth for size/avg)."""
    asset_id: str
    size: float
    avg_price: float
    current_price: float | None
    redeemable: bool = False


class VenueAdapter(Protocol):
    venue: str

    async def list_markets(self, category: str, limit: int = 20, offset: int = 0) -> list[Market]: ...
    async def search_markets(self, q: str, limit: int = 20) -> list[Market]: ...
    async def get_market(self, market_id: str) -> Market | None: ...
    async def prices(self, asset_ids: list[str]) -> dict[str, float]: ...
    async def account_positions(self, account: str) -> list[VenuePosition]: ...
    async def balance(self, account: str) -> float: ...
