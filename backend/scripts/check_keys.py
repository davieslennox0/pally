"""Check a World / DFlow API key against the real endpoints before switching anything on.

    .venv/bin/python scripts/check_keys.py                 # uses WORLD_API_KEY / DFLOW_API_KEY from .env
    WORLD_API_KEY=... .venv/bin/python scripts/check_keys.py

Never signs or sends a transaction. Prints what works and the env settings to use.
"""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import key_headers, settings  # noqa: E402

USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
HEADER_STYLES = ["x-api-key", "bearer", "x-world-api-key", "api-key"]
# A throwaway, valid-looking public key for "build me a tx" requests (nothing is signed).
PROBE_WALLET = "11111111111111111111111111111112"


def live_mint() -> tuple[str | None, str | None]:
    """A live Up/Down YES mint and its market, from Postgres (the indexer keeps it fresh)."""
    try:
        from sqlalchemy import select

        from app.db import SessionLocal
        from app.models import MarketCache
        with SessionLocal() as db:
            row = db.execute(select(MarketCache.yes_mint, MarketCache.question).where(MarketCache.updown_asset.is_not(None))
                             .order_by(MarketCache.end_date.asc()).limit(1)).first()
            return (row[0], row[1]) if row else (None, None)
    except Exception:  # noqa: BLE001
        return None, None


async def try_get(c: httpx.AsyncClient, url: str, key: str, params: dict | None = None, extra: dict | None = None) -> tuple[str | None, httpx.Response | None]:
    last = None
    for style in HEADER_STYLES:
        h = {"accept": "application/json", **(extra or {}), **key_headers(key, style)}
        try:
            r = await c.get(url, params=params, headers=h)
        except httpx.HTTPError as e:
            print(f"   ! {url}: {e}")
            return None, None
        last = r
        if r.status_code not in (401, 403):
            return style, r
    return None, last


def body_of(r: httpx.Response):
    try:
        return r.json()
    except ValueError:
        return r.text[:200] or f"(empty body, HTTP {r.status_code})"


def shape(d, depth: int = 0) -> str:
    if isinstance(d, dict):
        return "{" + ", ".join(f"{k}: {type(v).__name__}" for k, v in list(d.items())[:18]) + ("…" if len(d) > 18 else "") + "}"
    if isinstance(d, list):
        return f"list[{len(d)}] of " + (shape(d[0]) if d else "-")
    return type(d).__name__


async def main() -> None:
    mint, q = live_mint()
    print(f"live market for quotes: {q} ({mint})" if mint else "no live market in Postgres (indexer down?) — order checks skipped")
    report: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=20) as c:
        if settings.WORLD_API_KEY:
            print("\n== World key ==")
            style, r = await try_get(c, settings.WORLD_MARKETS_URL, settings.WORLD_API_KEY, {"limit": 3}, {"origin": settings.WORLD_ORIGIN})
            print(f"catalog {settings.WORLD_MARKETS_URL}: HTTP {r.status_code if r else '-'} (header: {style or 'none worked'})")
            if r is not None and r.status_code == 200:
                d = body_of(r)
                rows = d if isinstance(d, list) else (d.get("markets") or d.get("data") or d.get("items") or [])
                print("   top level:", shape(d))
                if rows:
                    print("   market fields:", shape(rows[0]))
                    m0 = rows[0]
                    print("   prices:", {k: m0.get(k) for k in ("yesBid", "yesAsk", "noBid", "noAsk") if k in m0}, "| accounts:", bool(m0.get("accounts")))
                report["WORLD_API_KEY_HEADER"] = style or ""
                report["catalog"] = "ok"
            if mint:
                style2, r = await try_get(c, settings.WORLD_ORDER_URL, settings.WORLD_API_KEY,
                                          {"inputMint": USDC, "outputMint": mint, "amount": 1_000_000, "slippageBps": 200}, {"origin": settings.WORLD_ORIGIN})
                print(f"order quote {settings.WORLD_ORDER_URL}: HTTP {r.status_code if r else '-'} (header: {style2 or 'none worked'})")
                if r is not None:
                    body = body_of(r)
                    print("   ", shape(body) if isinstance(body, (dict, list)) else body)
                    if r.status_code == 200:
                        report["world_order"] = "ok"
                        _, r2 = await try_get(c, settings.WORLD_ORDER_URL, settings.WORLD_API_KEY,
                                              {"inputMint": USDC, "outputMint": mint, "amount": 1_000_000, "slippageBps": 200, "userPublicKey": PROBE_WALLET},
                                              {"origin": settings.WORLD_ORIGIN})
                        if r2 is not None:
                            b2 = body_of(r2) if isinstance(body_of(r2), dict) else {}
                            print(f"   with userPublicKey: HTTP {r2.status_code}, transaction field: {'transaction' in b2}")
        if settings.DFLOW_API_KEY:
            print("\n== DFlow key ==")
            base = settings.DFLOW_TRADE_URL if "dev-" not in settings.DFLOW_TRADE_URL else "https://quote-api.dflow.net"
            if mint:
                style, r = await try_get(c, f"{base}/order", settings.DFLOW_API_KEY, {"inputMint": USDC, "outputMint": mint, "amount": 1_000_000, "slippageBps": 200})
                print(f"order quote {base}/order: HTTP {r.status_code if r else '-'} (header: {style or 'none worked'})")
                if r is not None:
                    body = body_of(r)
                    print("   ", body if isinstance(body, str) else shape(body))
                    if r.status_code == 200:
                        report["DFLOW_API_KEY_HEADER"] = style or ""
                        report["dflow_order"] = "ok"
            style, r = await try_get(c, f"{settings.DFLOW_METADATA_URL}/api/v1/events", settings.DFLOW_API_KEY, {"limit": 2, "withNestedMarkets": "true"})
            print(f"metadata {settings.DFLOW_METADATA_URL}: HTTP {r.status_code if r else '-'}")
            if r is not None and r.status_code == 200:
                report["dflow_metadata"] = "ok"
        if not (settings.WORLD_API_KEY or settings.DFLOW_API_KEY):
            print("Set WORLD_API_KEY or DFLOW_API_KEY (env or .env) and run again.")
            return

    print("\n== Result ==")
    print(json.dumps(report, indent=2))
    if report.get("world_order") == "ok":
        print(f"\nSwitch on: WORLD_API_KEY_HEADER={report.get('WORLD_API_KEY_HEADER') or 'x-api-key'}  ORDER_VENUE=world  TRADING_ENABLED=true")
    elif report.get("dflow_order") == "ok":
        print(f"\nSwitch on: DFLOW_API_KEY_HEADER={report.get('DFLOW_API_KEY_HEADER') or 'x-api-key'}  DFLOW_TRADE_URL=https://quote-api.dflow.net  ORDER_VENUE=dflow  TRADING_ENABLED=true")
    if report.get("catalog") == "ok":
        print("Live prices: the indexer overlays World's bid/ask automatically once WORLD_API_KEY is in the indexer's .env (restart pally-indexer).")


if __name__ == "__main__":
    asyncio.run(main())
