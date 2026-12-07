"""Pally data model (HACKATHON_WORLD.md): users, follows, calls, copies, fvf."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    handle: Mapped[str | None] = mapped_column(String(24), unique=True, index=True)
    wallet: Mapped[str] = mapped_column(String(44), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Follow(Base):
    __tablename__ = "follows"
    __table_args__ = (UniqueConstraint("follower_id", "followee_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    follower_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    followee_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Call(Base):
    """A posted position on a World market. status: open | won | lost | void."""
    __tablename__ = "calls"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    market_id: Mapped[str] = mapped_column(String(64), index=True)      # World market ledger address
    side: Mapped[str] = mapped_column(String(4))                        # YES | NO
    amount: Mapped[float] = mapped_column(Float)                        # CASH in
    price: Mapped[float] = mapped_column(Float)                         # CASH per outcome token at entry
    tx_sig: Mapped[str | None] = mapped_column(String(100), unique=True)
    status: Mapped[str] = mapped_column(String(8), default="open", index=True)
    pnl: Mapped[float | None] = mapped_column(Float)
    # Snapshot so the feed renders without a market lookup.
    question: Mapped[str] = mapped_column(Text, default="")
    outcome_label: Mapped[str] = mapped_column(String(32), default="")
    outcome_mint: Mapped[str | None] = mapped_column(String(44))
    end_date: Mapped[str | None] = mapped_column(String(40))
    price_to_beat: Mapped[float | None] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class Copy(Base):
    __tablename__ = "copies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    call_id: Mapped[int] = mapped_column(ForeignKey("calls.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    mode: Mapped[str] = mapped_column(String(4))                        # copy | fade
    tx_sig: Mapped[str | None] = mapped_column(String(100), unique=True)
    amount: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Fvf(Base):
    """Friend-vs-friend: creator takes a side, opponent takes the other. status: open | matched | settled | cancelled."""
    __tablename__ = "fvf"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    market_id: Mapped[str] = mapped_column(String(64), index=True)
    creator_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    opponent_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    creator_side: Mapped[str] = mapped_column(String(4))
    stake: Mapped[float] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(10), default="open")
    share_slug: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    question: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class FvfSpectator(Base):
    """Spectators who joined an FvF on one side."""
    __tablename__ = "fvf_spectators"
    __table_args__ = (UniqueConstraint("fvf_id", "user_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fvf_id: Mapped[int] = mapped_column(ForeignKey("fvf.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    side: Mapped[str] = mapped_column(String(4))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class MarketCache(Base):
    """World markets as written by the indexer (VPS). The API reads only this table."""
    __tablename__ = "market_cache"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    yes_mint: Mapped[str] = mapped_column(String(44), index=True)
    no_mint: Mapped[str] = mapped_column(String(44), index=True)
    category: Mapped[str] = mapped_column(String(16), index=True)
    league: Mapped[str | None] = mapped_column(String(40))
    updown_asset: Mapped[str | None] = mapped_column(String(8), index=True)
    question: Mapped[str] = mapped_column(Text, default="")
    end_date: Mapped[str | None] = mapped_column(String(40))
    has_price: Mapped[bool] = mapped_column(default=False, index=True)
    last_traded_at: Mapped[int | None] = mapped_column(Integer)
    volume: Mapped[float] = mapped_column(Float, default=0.0)
    data: Mapped[str] = mapped_column(Text)               # Market.to_dict() as JSON
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LivePrice(Base):
    __tablename__ = "live_prices"
    sym: Mapped[str] = mapped_column(String(8), primary_key=True)
    price: Mapped[float] = mapped_column(Float)
    publish_time: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(String(64))


class KV(Base):
    __tablename__ = "kv"
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class WindowPtb(Base):
    """Price to beat for an Up/Down window: the oracle price in force at the window's open. Written once."""
    __tablename__ = "window_ptb"
    market_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    price: Mapped[float] = mapped_column(Float)
    publish_time: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(String(64), default="Pyth @ window open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class TeamLogo(Base):
    """Team -> badge URL, fetched once per team by the indexer (never per page load)."""
    __tablename__ = "team_logos"
    team: Mapped[str] = mapped_column(String(80), primary_key=True)
    badge: Mapped[str | None] = mapped_column(Text)          # None = looked up, nothing found
    source: Mapped[str] = mapped_column(String(24), default="thesportsdb")
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Deposit(Base):
    """Naira -> USDC deposit through a ramp provider. status: created | awaiting_payment | payment_received |
    sending_usdc | completed | failed | expired. mode=mock rows are demos (no money moves)."""
    __tablename__ = "deposits"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(16), default="fonbnk")
    mode: Mapped[str] = mapped_column(String(8))
    ngn_amount: Mapped[float] = mapped_column(Float)
    rate: Mapped[float] = mapped_column(Float)             # NGN per 1 USDC
    fee_ngn: Mapped[float] = mapped_column(Float)
    usdc_out: Mapped[float] = mapped_column(Float)
    wallet: Mapped[str] = mapped_column(String(44))
    status: Mapped[str] = mapped_column(String(20), default="created", index=True)
    provider_order_id: Mapped[str | None] = mapped_column(String(80), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


# ---------------------------------------------------------------- leverage (devnet escrow program), from chain events
class LevOffer(Base):
    """Every offer created on-chain. state: open | matched | cancelled | settled."""
    __tablename__ = "lev_offers"
    contract: Mapped[str] = mapped_column(String(44), primary_key=True)
    maker: Mapped[str] = mapped_column(String(44), index=True)
    maker_side: Mapped[str] = mapped_column(String(5))
    market_ledger: Mapped[str] = mapped_column(String(44), index=True)
    entry_bps: Mapped[int] = mapped_column(Integer)
    leverage: Mapped[int] = mapped_column(Integer)
    contracts: Mapped[int] = mapped_column(Integer)
    maker_margin: Mapped[int] = mapped_column(Integer)
    taker_margin: Mapped[int] = mapped_column(Integer)
    lower_bps: Mapped[int] = mapped_column(Integer)
    upper_bps: Mapped[int] = mapped_column(Integer)
    offer_expiry_ts: Mapped[int] = mapped_column(Integer)
    expiry_ts: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(10), default="open", index=True)
    mark_bps: Mapped[int | None] = mapped_column(Integer, nullable=True)       # latest mark, refreshed by the chain indexer
    stale: Mapped[bool] = mapped_column(Boolean, default=False)                # |entry - mark| > 25% of the band half-width
    created_sig: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LevContract(Base):
    """A matched offer (maker vs taker)."""
    __tablename__ = "lev_contracts"
    contract: Mapped[str] = mapped_column(String(44), primary_key=True)
    taker: Mapped[str] = mapped_column(String(44), index=True)
    accepted_sig: Mapped[str] = mapped_column(String(100))
    accepted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LevSettlement(Base):
    __tablename__ = "lev_settlements"
    contract: Mapped[str] = mapped_column(String(44), primary_key=True)
    price_bps: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(14))
    long_payout: Mapped[int] = mapped_column(Integer)
    short_payout: Mapped[int] = mapped_column(Integer)
    dust: Mapped[int] = mapped_column(Integer, default=0)
    sig: Mapped[str] = mapped_column(String(100))
    settled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LevFaucet(Base):
    """Test-USDC (pUSDC) faucet claims: once per wallet per 24h."""
    __tablename__ = "lev_faucet"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    wallet: Mapped[str] = mapped_column(String(44), index=True)
    sig: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
