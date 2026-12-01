"""Naira deposits: quote, start, status, history, provider webhook."""
from __future__ import annotations

import json
import logging
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import Deposit, User
from ..ramp.base import RampNotConfigured
from ..ramp.fonbnk import STATUS_MAP, mock_status, ramp
from ..ratelimit import check, client_ip

router = APIRouter(prefix="/api/ramp")
log = logging.getLogger("pally.ramp")


def out(d: Deposit) -> dict:
    return {"id": d.id, "mode": d.mode, "demo": d.mode == "mock", "ngn_amount": d.ngn_amount, "rate": d.rate, "fee_ngn": d.fee_ngn,
            "usdc_out": d.usdc_out, "wallet": d.wallet, "status": d.status, "created_at": d.created_at.isoformat()}


@router.get("/quote")
async def quote(ngn: float = Query(gt=0, le=5_000_000), request: Request = None) -> dict:  # type: ignore[assignment]
    check(f"rampq:{client_ip(request)}", 60, 60)
    q = await ramp.quote(ngn)
    return {"mode": q.mode, "demo": q.mode == "mock", "ngn_amount": q.ngn_amount, "rate": q.rate, "fee_ngn": q.fee_ngn,
            "usdc_out": q.usdc_out, "min_ngn": q.min_ngn, "max_ngn": q.max_ngn,
            "priced_by_provider": q.mode != "mock"}


class StartIn(BaseModel):
    ngn: float = Field(gt=0, le=5_000_000)


@router.post("/deposits")
async def start(body: StartIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    check(f"ramps:{user.id}", 10, 300)
    q = await ramp.quote(body.ngn)
    if not (q.min_ngn <= body.ngn <= q.max_ngn):
        raise HTTPException(400, f"Deposits are ₦{q.min_ngn:,.0f} to ₦{q.max_ngn:,.0f}.")
    ref = secrets.token_hex(6)
    try:
        st = await ramp.start(body.ngn, user.wallet, ref, q)
    except RampNotConfigured as e:
        raise HTTPException(503, f"Naira deposits aren't switched on yet. ({e})")
    d = Deposit(user_id=user.id, mode=ramp.mode, ngn_amount=body.ngn, rate=q.rate, fee_ngn=q.fee_ngn, usdc_out=q.usdc_out,
                wallet=user.wallet, status="awaiting_payment", provider_order_id=st.provider_order_id or ref)
    db.add(d)
    db.commit()
    return {"deposit": out(d), "next": st.next}


async def _refresh(d: Deposit, db: Session) -> None:
    if d.status in ("completed", "failed", "expired"):
        return
    if d.mode == "mock":
        new = mock_status(d.created_at.replace(tzinfo=d.created_at.tzinfo or timezone.utc).timestamp())
    else:
        try:
            new = await ramp.status(d.provider_order_id or "")
        except Exception as e:  # noqa: BLE001
            log.warning("ramp status %s failed: %s", d.id, e)
            new = None
    if new and new != d.status:
        d.status, d.updated_at = new, datetime.now(timezone.utc)
        db.commit()


@router.get("/deposits/{dep_id}")
async def get_deposit(dep_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    d = db.get(Deposit, dep_id)
    if not d or d.user_id != user.id:
        raise HTTPException(404, "Deposit not found.")
    await _refresh(d, db)
    return out(d)


@router.get("/deposits")
async def my_deposits(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(Deposit).where(Deposit.user_id == user.id).order_by(Deposit.created_at.desc()).limit(20)).all()
    for d in rows[:3]:
        await _refresh(d, db)
    return {"deposits": [out(d) for d in rows]}


@router.post("/webhook/fonbnk")
async def fonbnk_webhook(request: Request, x_signature: str = Header(default=""), db: Session = Depends(get_db)) -> dict:
    raw = await request.body()
    if not ramp.verify_webhook(raw, x_signature):
        raise HTTPException(401, "Bad signature.")
    evt = json.loads(raw or b"{}")
    data = evt.get("data", evt)
    ref = str(data.get("orderParams") or "")
    new = STATUS_MAP.get(str(data.get("status", "")).lower())
    d = db.scalar(select(Deposit).where(Deposit.provider_order_id.in_([ref, str(data.get("orderId", ""))])))
    if d and new:
        d.status, d.updated_at = new, datetime.now(timezone.utc)
        if data.get("orderId"):
            d.provider_order_id = str(data["orderId"])
        db.commit()
    return {"ok": True}
