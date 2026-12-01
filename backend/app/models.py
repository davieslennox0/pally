"""Pally data model (HACKATHON_WORLD.md): users, follows, calls, copies, fvf."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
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
