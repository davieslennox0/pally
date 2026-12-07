"""Markets, live reference prices, quotes and (flagged) order building."""
from __future__ import annotations

import json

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
async def markets(category: str = "all", limit: int = Query(40, le=300), show_all: bool = True, league: str | None = None) -> dict:
    ad = active_adapter()
    ms = await (ad.list_markets(category, limit, show_all=show_all, league=league) if settings.ADAPTER == "db" else ad.list_markets(category, limit))
    return {"markets": [m.to_dict() for m in ms]}


@router.get("/leagues")
def leagues(category: str = "sports") -> Response:
    """Leagues with open markets (for the Sports sub-menu)."""
    ad = active_adapter()
    out = ad.leagues(category) if hasattr(ad, "leagues") else []
    return Response(json.dumps({"leagues": out}), media_type="application/json", headers={"Cache-Control": "public, s-maxage=60"})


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
async def quote(market_id: str, side: str, amount: float = Query(gt=0, le=10_000), action: str = Query("buy", pattern="^(buy|sell)$")) -> dict:
    """buy: pay `amount` USDC -> shares. sell: sell `amount` shares -> USDC. Tries the order venue; falls back to the
    current price as an estimate."""
    m, o = await _outcome(market_id, side)
    raw = int(amount * 10 ** USDC_DECIMALS)
    src, dst = (USDC_MINT, o.asset_id) if action == "buy" else (o.asset_id, USDC_MINT)
    try:
        q = await dflow.order(src, dst, raw)
        out = int(q["outAmount"]) / 10 ** USDC_DECIMALS
        if action == "buy":
            return {"source": "quote", "action": action, "shares": out, "avg_price": amount / out if out else None,
                    "price_impact_pct": q.get("priceImpactPct"), "payout_if_win": out, "trading_enabled": settings.trading_live}
        return {"source": "quote", "action": action, "usdc_out": out, "avg_price": out / amount if amount else None,
                "price_impact_pct": q.get("priceImpactPct"), "trading_enabled": settings.trading_live}
    except DFlowError as e:
        if o.price is None:
            return {"source": "none", "action": action, "trading_enabled": settings.trading_live,
                    "note": "No live quote or recent trade for this side yet."}
        base = {"source": "estimate", "action": action, "avg_price": o.price, "trading_enabled": settings.trading_live,
                "note": "Estimate from the last traded price. Fees and slippage not included.", "venue": e.code}
        if action == "buy":
            return {**base, "shares": amount / o.price, "payout_if_win": amount / o.price}
        return {**base, "usdc_out": amount * o.price}


ORDER_ERRORS = {
    "route_not_found": "This market can't be traded right now. Try another market or a smaller amount.",
    "insufficient_funds": "Not enough USDC in your wallet for this order.",
    "price_impact_too_high": "That amount would move the price too much. Try a smaller amount.",
    "market_closed": "This market has closed.",
}


class OrderIn(BaseModel):
    market_id: str
    side: str = Field(pattern="^(YES|NO|yes|no)$")
    amount: float = Field(gt=0, le=10_000)          # buy: USDC in; sell: outcome shares
    action: str = Field("buy", pattern="^(buy|sell)$")
    slippage_bps: int = Field(200, ge=10, le=1000)


@router.post("/order")
async def order(body: OrderIn, user: User = Depends(current_user)) -> dict:
    """Unsigned transaction for the user's own wallet to sign. Pally never holds keys.
    buy: USDC -> outcome token (CASH swap happens inside the tx). sell: outcome token -> USDC."""
    if not settings.trading_for(user.wallet):
        raise HTTPException(403, "Trading opens soon.")
    check(f"order:{user.id}", 20, 60)
    _m, o = await _outcome(body.market_id, body.side)
    raw = int(body.amount * 10 ** USDC_DECIMALS)          # USDC and outcome tokens both use 6 decimals
    src, dst = (USDC_MINT, o.asset_id) if body.action == "buy" else (o.asset_id, USDC_MINT)
    try:
        q = await dflow.order(src, dst, raw, user=user.wallet, slippage_bps=body.slippage_bps)
    except DFlowError as e:
        log.warning("order failed: %s", e)
        raise HTTPException(502 if (e.status or 500) >= 500 else 400, ORDER_ERRORS.get(e.code or "", "Couldn't build the order. Try again."))
    if not q.get("transaction"):
        raise HTTPException(502, "The order came back without a transaction. Try again.")
    return {"transaction": q.get("transaction"), "last_valid_block_height": q.get("lastValidBlockHeight"),
            "out_amount": q.get("outAmount"), "min_out_amount": q.get("minOutAmount"), "action": body.action}


@router.get("/tx/{sig}")
async def tx_status(sig: str) -> dict:
    """pending | confirmed | failed for a submitted transaction."""
    if not (60 <= len(sig) <= 100):
        raise HTTPException(400, "Bad signature.")
    try:
        st = (await world_chain.rpc("getSignatureStatuses", [[sig], {"searchTransactionHistory": True}]))["value"][0]
    except RuntimeError:
        raise HTTPException(400, "Bad signature.")
    if not st:
        return {"status": "pending"}
    if st.get("err"):
        return {"status": "failed", "error": str(st["err"])[:200]}
    return {"status": "confirmed" if st.get("confirmationStatus") in ("confirmed", "finalized") else "pending"}


@router.get("/positions")
async def positions(wallet: str, request: Request) -> dict:
    """The wallet's World outcome tokens (Token-2022), joined to markets, valued at the current price."""
    from sqlalchemy import or_, select

    from ..adapters.db_cache import _market
    from ..db import SessionLocal
    from ..deps import valid_wallet
    from ..models import MarketCache
    if not valid_wallet(wallet):
        raise HTTPException(400, "That isn't a Solana wallet address.")
    check(f"pos:{client_ip(request)}", 30, 60)
    res = await world_chain.rpc("getTokenAccountsByOwner", [wallet, {"programId": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"}, {"encoding": "jsonParsed"}])
    held: dict[str, float] = {}
    for a in res["value"]:
        data = a["account"].get("data")
        if not isinstance(data, dict):        # an account the RPC couldn't parse: not one of World's outcome tokens
            continue
        info = data["parsed"]["info"]
        amt = float(info["tokenAmount"].get("uiAmountString") or 0)
        if amt > 0 and info["mint"] != CASH_MINT:
            held[info["mint"]] = held.get(info["mint"], 0.0) + amt
    out = []
    if held:
        with SessionLocal() as db:
            rows = db.scalars(select(MarketCache.data).where(or_(MarketCache.yes_mint.in_(held), MarketCache.no_mint.in_(held)))).all()
        for data in rows:
            m = _market(data)
            for o in m.outcomes:
                if o.asset_id in held:
                    out.append({"market_id": m.id, "question": m.question, "side": o.side, "label": o.label, "shares": held[o.asset_id],
                                "price": o.price, "value": round(held[o.asset_id] * o.price, 2) if o.price else None,
                                "end_date": m.end_date, "open": m.accepting_orders})
    return {"positions": sorted(out, key=lambda p: -(p["value"] or 0))}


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
    """Relays a user-signed transaction. World orders go through World's Lander (it adds its own signature);
    others through the server's RPC. Never signs for the user."""
    if not settings.trading_for(user.wallet):
        raise HTTPException(403, "Trading opens soon.")
    check(f"submit:{user.id}", 20, 60)
    if settings.ORDER_VENUE == "world":
        import httpx

        from ..config import key_headers
        payload = {"jsonrpc": "2.0", "id": 1, "method": "sendTransaction",
                   "params": [body.transaction, {"encoding": "base64", "skipPreflight": True, "maxRetries": 2}]}
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.post(settings.WORLD_LANDER_URL, json=payload,
                             headers={"content-type": "application/json", "user-agent": "Pally/1.0", **key_headers(settings.WORLD_API_KEY, settings.WORLD_API_KEY_HEADER or "x-api-key")})
        try:
            j = r.json()
        except ValueError:
            j = {}
        if r.status_code != 200 or "error" in j or not j.get("result"):
            log.warning("lander submit failed: HTTP %s %s", r.status_code, str(j.get("error") or r.text)[:300])
            raise HTTPException(400, "The network rejected this transaction.")
        return {"signature": j["result"]}
    try:
        sig = await world_chain.rpc("sendTransaction", [body.transaction, {"encoding": "base64", "maxRetries": 3}])
    except RuntimeError as e:
        log.warning("submit failed: %s", e)
        raise HTTPException(400, "The network rejected this transaction.")
    return {"signature": sig}