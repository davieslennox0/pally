"""Devnet helpers for Pally Leverage: the pUSDC (Pally USDC) test faucet, the offer book, and unsigned
create/accept transactions for the browser wallet to sign.

Stale-offer protection:
  - create: entry is always the current World mid (no manual entry); offer window 15 min.
  - book: offers whose entry has drifted > 25% of the band half-width from the mark are flagged stale and left out.
  - accept: the mark is re-checked server-side right before the transaction is built.
"""
from __future__ import annotations

import base64
import logging
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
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
USER_OFFER_S = 15 * 60                  # user offers: 15 min to be faded
MAX_TERM_S = 3 * 24 * 3600              # a contract runs at most 3 days (or until an hour before the market closes)
HOUSE_LABEL = "Pally House"


def _on() -> None:
    if settings.LEV_CLUSTER != "devnet" or not settings.LEV_MINT:
        raise HTTPException(503, "Leverage is only available on devnet and isn't switched on.")


class FaucetIn(BaseModel):
    wallet: str


@router.post("/faucet")
def faucet(body: FaucetIn, request: Request, db: Session = Depends(get_db)) -> dict:
    """Mints 100 pUSDC to the wallet (and a little devnet SOL for fees). Once per wallet per 24h. Devnet only."""
    _on()
    if not settings.LEV_FAUCET_SECRET:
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


def _label(wallet: str | None) -> str | None:
    return HOUSE_LABEL if wallet and wallet == settings.LEV_HOUSE else None


@router.get("/leverage")
def leverage_state(db: Session = Depends(get_db)) -> dict:
    """The book (open, fresh, fadeable offers), plus all recent offers with their state, from the chain indexer."""
    offers = db.scalars(select(LevOffer).order_by(LevOffer.created_at.desc()).limit(300)).all()
    contracts = {c.contract: c for c in db.scalars(select(LevContract)).all()}
    settled = {s.contract: s for s in db.scalars(select(LevSettlement)).all()}
    now = time.time()

    def row(o: LevOffer) -> dict:
        c, s = contracts.get(o.contract), settled.get(o.contract)
        expired = o.state == "open" and now >= o.offer_expiry_ts
        return {"contract": o.contract, "maker": o.maker, "maker_label": _label(o.maker), "maker_side": o.maker_side,
                "market_ledger": o.market_ledger, "entry_bps": o.entry_bps, "leverage": o.leverage,
                "maker_margin": o.maker_margin / 1e6, "taker_margin": o.taker_margin / 1e6,
                "lower_bps": o.lower_bps, "upper_bps": o.upper_bps, "offer_expiry_ts": o.offer_expiry_ts, "expiry_ts": o.expiry_ts,
                "state": o.state, "mark_bps": o.mark_bps, "stale": bool(o.stale), "expired": expired,
                "fadeable": o.state == "open" and not o.stale and not expired,
                "created_sig": o.created_sig, "taker": c.taker if c else None, "taker_label": _label(c.taker if c else None),
                "accepted_sig": c.accepted_sig if c else None,
                "settlement": ({"price_bps": s.price_bps, "reason": s.reason, "long_payout": s.long_payout / 1e6,
                                "short_payout": s.short_payout / 1e6, "sig": s.sig} if s else None)}
    rows = [row(o) for o in offers]
    return {"program": settings.LEV_PROGRAM_ID, "cluster": settings.LEV_CLUSTER, "mint": settings.LEV_MINT,
            "house": settings.LEV_HOUSE or None, "book": [r for r in rows if r["fadeable"]], "offers": rows}


class CreateIn(BaseModel):
    wallet: str
    market: str                                    # World market ledger (Pally market id)
    side: str = Field(pattern="^(long|short)$")
    leverage: int = Field(ge=2, le=5)
    margin: float = Field(gt=0, le=20)             # pUSDC


@router.post("/lev/create")
def lev_create(body: CreateIn, request: Request) -> dict:
    """Unsigned create_offer tx at entry = current World mid. The maker signs and submits it."""
    _on()
    if not valid_wallet(body.wallet):
        raise HTTPException(400, "That isn't a Solana wallet address.")
    check(f"levtx:{client_ip(request)}", 30, 60)
    from solders.pubkey import Pubkey

    from ..lev import chain as C
    from ..lev import mark as M
    m = M.market(body.market)
    if not m or not m.get("accepting_orders") or m["extra"].get("updown_asset"):
        raise HTTPException(400, "That market isn't open for leverage.")
    entry = M.mid(body.market, max_age=5, m=m)
    if entry is None or not (M.MIN_ENTRY <= entry <= M.MAX_ENTRY):
        raise HTTPException(409, "No live price for this market right now.")
    now = int(time.time())
    close = m.get("end_date") or m["extra"].get("close_time")
    close_ts = int(datetime.fromisoformat(str(close).replace("Z", "+00:00")).timestamp()) if close else now + MAX_TERM_S
    expiry = min(close_ts - 3600, now + MAX_TERM_S)
    offer_expiry = now + USER_OFFER_S
    if expiry <= offer_expiry + 60:
        raise HTTPException(400, "This market closes too soon for a leveraged position.")
    margin = int(round(body.margin * 1e6))
    maker, mint = Pubkey.from_string(body.wallet), Pubkey.from_string(settings.LEV_MINT)
    nonce = time.time_ns() // 1000
    contract = C.contract_pda(maker, nonce)
    ix = C.ix("create_offer", {"maker": maker, "contract": contract, "vault": C.vault_pda(contract), "maker_token": C.ata(maker, mint),
                               "collateral_mint": mint, "market_ledger": Pubkey.from_string(body.market),
                               "yes_mint": Pubkey.from_string(m["extra"]["yes_mint"])},
              nonce, C.SIDE[body.side], entry, body.leverage, margin, offer_expiry, expiry)
    h = M.half_width(body.side, entry, body.leverage)
    return {"tx": C.unsigned_tx(C.Rpc(), [ix], maker), "contract": str(contract), "entry_bps": entry,
            "lower_bps": max(0, round(entry - h)), "upper_bps": min(10_000, round(entry + h)),
            "offer_expiry_ts": offer_expiry, "expiry_ts": expiry}


class AcceptIn(BaseModel):
    wallet: str
    contract: str


@router.post("/lev/accept")
def lev_accept(body: AcceptIn, request: Request) -> dict:
    """Unsigned accept_offer tx (fade). Re-checks the offer on-chain and the mark right before building it."""
    _on()
    if not (valid_wallet(body.wallet) and valid_wallet(body.contract)):
        raise HTTPException(400, "Bad wallet or offer address.")
    check(f"levtx:{client_ip(request)}", 30, 60)
    from solders.pubkey import Pubkey

    from ..lev import chain as C
    from ..lev import mark as M
    rpc = C.Rpc()
    k = C.get_contract(rpc, body.contract)
    if not k or k["state"] != "open":
        raise HTTPException(409, "This offer has already been taken or cancelled.")
    if k["maker"] == body.wallet:
        raise HTTPException(400, "You can't fade your own offer.")
    if time.time() >= k["offer_expiry_ts"] - 5:
        raise HTTPException(409, "This offer has expired.")
    mk = M.mid(k["market_ledger"], max_age=3)
    if M.is_stale(k["maker_side"], k["entry_bps"], k["leverage"], mk):
        raise HTTPException(409, "Price moved — offer stale.")
    taker, mint, c = Pubkey.from_string(body.wallet), Pubkey.from_string(settings.LEV_MINT), Pubkey.from_string(body.contract)
    ix = C.ix("accept_offer", {"taker": taker, "contract": c, "vault": C.vault_pda(c), "taker_token": C.ata(taker, mint)})
    return {"tx": C.unsigned_tx(rpc, [ix], taker), "mark_bps": mk, "taker_margin": k["taker_margin"] / 1e6}


class SubmitIn(BaseModel):
    tx: str                                         # base64 signed transaction


@router.post("/lev/submit")
def lev_submit(body: SubmitIn, request: Request) -> dict:
    """Relays a wallet-signed leverage transaction to devnet."""
    _on()
    check(f"levtx:{client_ip(request)}", 30, 60)
    try:
        base64.b64decode(body.tx, validate=True)
    except ValueError:
        raise HTTPException(400, "Bad transaction.")
    from ..lev import chain as C
    try:
        sig = C.Rpc().call("sendTransaction", [body.tx, {"encoding": "base64", "preflightCommitment": "confirmed"}])
    except RuntimeError as e:
        msg = str(e)
        friendly = ("Price moved — offer stale." if "Stale" in msg else
                    "This offer has already been taken." if "NotOpen" in msg else
                    "Not enough pUSDC. Get some from the faucet." if "insufficient" in msg.lower() else
                    "The transaction was rejected.")
        raise HTTPException(409, friendly)
    return {"sig": sig, "explorer": f"https://explorer.solana.com/tx/{sig}?cluster=devnet"}
