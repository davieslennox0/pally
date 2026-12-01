"""Fonbnk naira -> USDC (Solana) on-ramp.

mock     no network calls; deterministic demo rate/fee; status advances on a timer. UI labels it "Demo deposit".
sandbox  https://sandbox-api.fonbnk.com + https://sandbox-pay.fonbnk.com (credentials from sandbox-dashboard.fonbnk.com)
live     https://api.fonbnk.com + https://pay.fonbnk.com (needs a KYB-verified merchant)

Documented pieces used here (docs.fonbnk.com):
- API auth headers: x-client-id, x-timestamp (ms), x-signature = Base64(HMAC-SHA256(Base64Decode(secret), f"{ts}:{path_with_query}"))
- GET /api/v2/order?orderId=…  (order status), GET /api/v2/order-limits
- Pay Widget params: source, signature (HS256 JWT signed with the URL signature secret), network=SOLANA, asset=USDC,
  currency=local, amount, countryIsoCode=NG, currencyIsoCode=NGN, paymentChannel=bank, address, callbackUrl, orderParams
- Webhook 'order-status-change': header x-signature = hex(SHA256(raw_body + hex(SHA256(secret))))
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import time
from urllib.parse import urlencode

import httpx
import jwt

from ..config import settings
from .base import STEPS, Quote, RampNotConfigured, Started

HOSTS = {"sandbox": ("https://sandbox-api.fonbnk.com", "https://sandbox-pay.fonbnk.com"),
         "live": ("https://api.fonbnk.com", "https://pay.fonbnk.com")}
# Fonbnk order statuses -> Pally's tracker steps
STATUS_MAP = {"pending": "awaiting_payment", "awaiting_payment": "awaiting_payment", "payment_received": "payment_received",
              "processing": "sending_usdc", "sending": "sending_usdc", "completed": "completed", "success": "completed",
              "failed": "failed", "cancelled": "failed", "expired": "expired"}
MIN_NGN, MAX_NGN = 1_500.0, 700_000.0          # docs snapshot: 1,408 – 704,082 NGN (bank); live mode reads order-limits


class Fonbnk:
    name = "fonbnk"

    def __init__(self) -> None:
        self.mode = settings.RAMP_MODE

    # ---------------------------------------------------------------- helpers
    def _headers(self, path_with_query: str) -> dict[str, str]:
        if not (settings.FONBNK_CLIENT_ID and settings.FONBNK_CLIENT_SECRET):
            raise RampNotConfigured("Fonbnk API credentials are not set.")
        ts = str(int(time.time() * 1000))
        mac = hmac.new(base64.b64decode(settings.FONBNK_CLIENT_SECRET), f"{ts}:{path_with_query}".encode(), hashlib.sha256).digest()
        return {"x-client-id": settings.FONBNK_CLIENT_ID, "x-timestamp": ts, "x-signature": base64.b64encode(mac).decode()}

    async def _get(self, path_with_query: str) -> dict:
        api, _ = HOSTS[self.mode]
        async with httpx.AsyncClient(timeout=12) as c:
            r = await c.get(api + path_with_query, headers=self._headers(path_with_query))
        r.raise_for_status()
        return r.json()

    # ---------------------------------------------------------------- interface
    async def quote(self, ngn_amount: float) -> Quote:
        if self.mode == "mock":
            rate = settings.RAMP_MOCK_RATE
            fee = round(ngn_amount * settings.RAMP_MOCK_FEE_PCT / 100, 2)
            return Quote(ngn_amount, rate, fee, round((ngn_amount - fee) / rate, 2), MIN_NGN, MAX_NGN, "mock")
        # sandbox/live: the hosted widget prices the order itself; we show the limits and send the amount through.
        limits = {"min": MIN_NGN, "max": MAX_NGN}
        try:
            data = await self._get("/api/v2/order-limits?countryIsoCode=NG&type=deposit")
            limits["min"] = float(data.get("min", MIN_NGN))
            limits["max"] = float(data.get("max", MAX_NGN))
        except (httpx.HTTPError, ValueError, RampNotConfigured):
            pass
        return Quote(ngn_amount, 0.0, 0.0, 0.0, limits["min"], limits["max"], self.mode)

    async def start(self, ngn_amount: float, wallet: str, ref: str, quote: Quote) -> Started:
        if self.mode == "mock":
            return Started(provider_order_id=f"demo-{ref}", next={"type": "demo"})
        if not (settings.FONBNK_SOURCE and settings.FONBNK_URL_SECRET):
            raise RampNotConfigured("Fonbnk widget credentials are not set.")
        _, pay = HOSTS[self.mode]
        params = {"source": settings.FONBNK_SOURCE, "network": "SOLANA", "asset": "USDC", "currency": "local",
                  "amount": int(ngn_amount), "countryIsoCode": "NG", "currencyIsoCode": "NGN", "paymentChannel": "bank",
                  "address": wallet, "orderParams": ref, "callbackUrl": f"{settings.PUBLIC_BASE_URL}/me?deposit={ref}"}
        params["signature"] = jwt.encode({"uid": ref, "address": wallet, "exp": int(time.time()) + 900}, settings.FONBNK_URL_SECRET, algorithm="HS256")
        return Started(provider_order_id=None, next={"type": "redirect", "url": f"{pay}/?{urlencode(params)}"})

    async def status(self, provider_order_id: str) -> str | None:
        if self.mode == "mock" or not provider_order_id:
            return None
        data = await self._get(f"/api/v2/order?orderId={provider_order_id}")
        return STATUS_MAP.get(str(data.get("status", "")).lower())

    def verify_webhook(self, raw_body: bytes, signature: str) -> bool:
        if not settings.FONBNK_WEBHOOK_SECRET:
            return False
        want = hashlib.sha256(raw_body + hashlib.sha256(settings.FONBNK_WEBHOOK_SECRET.encode()).hexdigest().encode()).hexdigest()
        return hmac.compare_digest(want, signature or "")


def mock_status(created_ts: float) -> str:
    """Demo timeline: 0-12s awaiting payment, 12-25s received, 25-40s sending, then completed."""
    age = time.time() - created_ts
    return STEPS[0] if age < 12 else STEPS[1] if age < 25 else STEPS[2] if age < 40 else STEPS[3]


ramp = Fonbnk()
