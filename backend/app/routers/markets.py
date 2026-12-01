"""Markets, live reference prices, quotes and (flagged) order building."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from ..adapters.dflow import DFlowError, active_adapter, dflow
from ..adapters.world import CASH_DECIMALS, CASH_MINT

USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"   # users pay in USDC; DFlow swaps it into CASH in the same tx
USDC_DECIMALS = 6
from ..adapters.world_chain import world_chain
from ..config import settings
from ..deps import current_user
from ..models import User
from ..ratelimit import check, client_ip

router = APIRouter(prefix="/api")
log = logging.getLogger("pally.markets")


@router.get("/config")
def config() -> dict:
    return {"app_name": settings.APP_NAME, "trading_enabled": settings.trading_live, "cash_mint": CASH_MINT, "pay_mint": USDC_MINT,
            "adapter": settings.ADAPTER, "price_kind": "last_traded" if settings.ADAPTER in ("world_chain", "db") else "quote",
            "sign_in": bool(settings.SESSION_SECRET), "privy_app_id": settings.PRIVY_APP_ID or None}


@router.get("/markets")
async def markets(category: str = "all", limit: int = Query(40, le=300), show_all: bool = True) -> dict:
    ad = active_adapter()
    ms = await (ad.list_markets(category, limit, show_all=show_all) if settings.ADAPTER == "db" else ad.list_markets(category, limit))
    return {"markets": [m.to_dict() for m in ms]}


@router.get("/search")
async def search(q: str = Query(min_length=2, max_length=60), limit: int = Query(20, le=50)) -> dict:
    ms = await active_adapter().search_markets(q, limit)
    return {"markets": [m.to_dict() for m in ms if m.accepting_orders]}


@router.get("/hub")
def hub() -> Response:
    """Games (paired moneylines + lines) and events (grouped multi-outcome markets), built by the indexer."""
    from ..db import SessionLocal
    from ..models import KV
    with SessionLocal() as db:
        kv = db.get(KV, "hub")
    return Response(kv.value if kv else '{"games":[],"events":[]}', media_type="application/json")


@router.get("/markets/{market_id}")
async def market(market_id: str) -> dict:
    m = await active_adapter().get_market(market_id)
    if not m:
        raise HTTPException(404, "Market not found or already settled.")
    return m.to_dict()


@router.get("/prices/live")
async def live_prices() -> dict:
    ad = active_adapter()
    return {"prices": await (ad.live_prices() if hasattr(ad, "live_prices") else world_chain.live_prices())}


async def _outcome(market_id: str, side: str):
    m = await active_adapter().get_market(market_id)
    if not m or not m.accepting_orders:
        raise HTTPException(404, "This market isn't open.")
    o = next((o for o in m.outcomes if o.side == side.upper()), None)
    if not o or not o.asset_id:
        raise HTTPException(400, "Pick YES or NO.")
    return m, o


@router.get("/quote")
async def quote(market_id: str, side: str, amount: float = Query(gt=0, le=10_000)) -> dict:
    """Quote preview for paying `amount` USDC. Tries DFlow; falls back to an estimate from the last traded price."""
    m, o = await _outcome(market_id, side)
    raw = int(amount * 10 ** USDC_DECIMALS)
    try:
        q = await dflow.order(USDC_MINT, o.asset_id, raw)
        shares = int(q["outAmount"]) / 10 ** CASH_DECIMALS
        return {"source": "dflow", "shares": shares, "avg_price": amount / shares if shares else None,
                "price_impact_pct": q.get("priceImpactPct"), "payout_if_win": shares,
                "trading_enabled": settings.trading_live}
    except DFlowError as e:
        if o.price is None:
            return {"source": "none", "trading_enabled": settings.trading_live,
                    "note": "No live quote or recent trade for this side yet."}
        shares = amount / o.price
        return {"source": "estimate", "shares": shares, "avg_price": o.price, "payout_if_win": shares,
                "trading_enabled": settings.trading_live,
                "note": "Estimate from the last traded price. Fees and slippage not included.",
                "dflow": e.code}


class OrderIn(BaseModel):
    market_id: str
    side: str = Field(pattern="^(YES|NO|yes|no)$")
    amount: float = Field(gt=0, le=10_000)
    slippage_bps: int = Field(200, ge=10, le=1000)


@router.post("/order")
async def order(body: OrderIn, user: User = Depends(current_user)) -> dict:
    """Unsigned transaction for the user's own wallet to sign. Pally never holds keys."""
    if not settings.trading_live:
        raise HTTPException(403, "Trading opens soon.")
    check(f"order:{user.id}", 20, 60)
    _m, o = await _outcome(body.market_id, body.side)
    try:
        q = await dflow.order(USDC_MINT, o.asset_id, int(body.amount * 10 ** USDC_DECIMALS),
                              user=user.wallet, slippage_bps=body.slippage_bps)
    except DFlowError as e:
        log.warning("order failed: %s", e)
        raise HTTPException(502, "Couldn't build the order. Try again.")
    return {"transaction": q.get("transaction"), "last_valid_block_height": q.get("lastValidBlockHeight"),
            "out_amount": q.get("outAmount"), "min_out_amount": q.get("minOutAmount")}


@router.get("/balance")
async def balance(wallet: str, request: Request) -> dict:
    """USDC, CASH (Token-2022, World winnings) and SOL balances for a wallet, read through the server's RPC."""
    from ..deps import valid_wallet
    if not valid_wallet(wallet):
        raise HTTPException(400, "That isn't a Solana wallet address.")
    check(f"bal:{client_ip(request)}", 30, 60)
    accts = await world_chain.rpc("getTokenAccountsByOwner", [wallet, {"mint": CASH_MINT}, {"encoding": "jsonParsed"}])
    cash = sum(float(a["account"]["data"]["parsed"]["info"]["tokenAmount"].get("uiAmountString") or 0) for a in accts["value"])
    ua = await world_chain.rpc("getTokenAccountsByOwner", [wallet, {"mint": USDC_MINT}, {"encoding": "jsonParsed"}])
    usdc = sum(float(a["account"]["data"]["parsed"]["info"]["tokenAmount"].get("uiAmountString") or 0) for a in ua["value"])
    sol = (await world_chain.rpc("getBalance", [wallet]))["value"] / 1e9
    return {"usdc": usdc, "cash": cash, "sol": sol}


class SubmitIn(BaseModel):
    transaction: str = Field(max_length=4000)   # base64, already signed by the user's wallet


@router.post("/submit")
async def submit(body: SubmitIn, user: User = Depends(current_user)) -> dict:
    """Relays a user-signed transaction to Solana (keeps the RPC key server-side). Never signs."""
    if not settings.trading_live:
        raise HTTPException(403, "Trading opens soon.")
    check(f"submit:{user.id}", 20, 60)
    try:
        sig = await world_chain.rpc("sendTransaction", [body.transaction, {"encoding": "base64", "maxRetries": 3}])
    except RuntimeError as e:
        log.warning("submit failed: %s", e)
        raise HTTPException(400, "The network rejected this transaction.")
    return {"signature": sig}
