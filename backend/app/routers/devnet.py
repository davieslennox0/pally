"""Devnet helpers for Pally Leverage: the pUSDC (Pally USDC) test faucet and read-only leverage data."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import valid_wallet
from ..models import LevContract, LevFaucet, LevOffer, LevSettlement
from ..ratelimit import check, client_ip

router = APIRouter(prefix="/api/devnet")
log = logging.getLogger("pally.devnet")
FAUCET_PUSDC = 100 * 1_000_000          # 100 pUSDC (6 decimals)
SOL_DRIP = 50_000_000                   # 0.05 devnet SOL for fees, when the wallet has less than 0.02
COOLDOWN = timedelta(hours=24)


class FaucetIn(BaseModel):
    wallet: str


@router.post("/faucet")
def faucet(body: FaucetIn, request: Request, db: Session = Depends(get_db)) -> dict:
    """Mints 100 pUSDC to the wallet (and a little devnet SOL for fees). Once per wallet per 24h. Devnet only."""
    if settings.LEV_CLUSTER != "devnet" or not (settings.LEV_FAUCET_SECRET and settings.LEV_MINT):
        raise HTTPException(503, "The test-USDC faucet isn't switched on.")
    if not valid_wallet(body.wallet):
        raise HTTPException(400, "That isn't a Solana wallet address.")
    check(f"faucet:{client_ip(request)}", 5, 3600)
    last = db.scalar(select(func.max(LevFaucet.created_at)).where(LevFaucet.wallet == body.wallet))
    if last and datetime.now(timezone.utc) - last.replace(tzinfo=last.tzinfo or timezone.utc) < COOLDOWN:
        nxt = last.replace(tzinfo=last.tzinfo or timezone.utc) + COOLDOWN
        raise HTTPException(429, f"Already claimed. Try again after {nxt:%H:%M} UTC.")
    from solders.pubkey import Pubkey

    from ..lev import chain as C
    rpc = C.Rpc()
    fk = C.load_keypair(settings.LEV_FAUCET_SECRET)
    owner, mint = Pubkey.from_string(body.wallet), Pubkey.from_string(settings.LEV_MINT)
    ixs = [C.create_ata_idempotent(fk.pubkey(), owner, mint), C.mint_to(mint, C.ata(owner, mint), fk.pubkey(), FAUCET_PUSDC)]
    sol_sent = False
    try:
        if rpc.balance(owner) < 20_000_000:
            ixs.append(C.sol_transfer(fk.pubkey(), owner, SOL_DRIP))
            sol_sent = True
        sig = rpc.send(ixs, fk)
    except Exception as e:  # noqa: BLE001
        log.warning("faucet failed for %s: %s", body.wallet[:8], str(e)[:200])
        raise HTTPException(502, "The faucet couldn't send right now. Try again in a minute.")
    db.add(LevFaucet(wallet=body.wallet, sig=sig))
    db.commit()
    return {"sig": sig, "pusdc": FAUCET_PUSDC / 1e6, "sol": SOL_DRIP / 1e9 if sol_sent else 0,
            "explorer": f"https://explorer.solana.com/tx/{sig}?cluster=devnet"}


@router.get("/leverage")
def leverage_state(db: Session = Depends(get_db)) -> dict:
    """Open offers, matched contracts and recent settlements (from the chain indexer)."""
    offers = db.scalars(select(LevOffer).order_by(LevOffer.created_at.desc()).limit(200)).all()
    contracts = {c.contract: c for c in db.scalars(select(LevContract)).all()}
    settled = {s.contract: s for s in db.scalars(select(LevSettlement)).all()}

    def row(o: LevOffer) -> dict:
        c, s = contracts.get(o.contract), settled.get(o.contract)
        return {"contract": o.contract, "maker": o.maker, "maker_side": o.maker_side, "market_ledger": o.market_ledger,
                "entry_bps": o.entry_bps, "leverage": o.leverage, "maker_margin": o.maker_margin / 1e6, "taker_margin": o.taker_margin / 1e6,
                "lower_bps": o.lower_bps, "upper_bps": o.upper_bps, "offer_expiry_ts": o.offer_expiry_ts, "expiry_ts": o.expiry_ts,
                "state": o.state, "created_sig": o.created_sig, "taker": c.taker if c else None, "accepted_sig": c.accepted_sig if c else None,
                "settlement": ({"price_bps": s.price_bps, "reason": s.reason, "long_payout": s.long_payout / 1e6,
                                "short_payout": s.short_payout / 1e6, "sig": s.sig} if s else None)}
    return {"program": settings.LEV_PROGRAM_ID, "cluster": settings.LEV_CLUSTER, "mint": settings.LEV_MINT,
            "offers": [row(o) for o in offers]}
