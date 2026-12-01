"""Generic ramp interface: quote NGN -> USDC, start a deposit, read its status, verify provider webhooks."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

STEPS = ["awaiting_payment", "payment_received", "sending_usdc", "completed"]


class RampNotConfigured(RuntimeError):
    pass


@dataclass
class Quote:
    ngn_amount: float
    rate: float            # NGN per USDC
    fee_ngn: float
    usdc_out: float
    min_ngn: float
    max_ngn: float
    mode: str
    quote_id: str | None = None


@dataclass
class Started:
    provider_order_id: str | None
    next: dict             # what the client does next: {"type": "demo"} | {"type": "redirect", "url": ...}


class Ramp(Protocol):
    name: str
    mode: str

    async def quote(self, ngn_amount: float) -> Quote: ...
    async def start(self, ngn_amount: float, wallet: str, ref: str, quote: Quote) -> Started: ...
    async def status(self, provider_order_id: str) -> str | None: ...
    def verify_webhook(self, raw_body: bytes, signature: str) -> bool: ...
