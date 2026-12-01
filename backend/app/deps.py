"""Wallet-signature auth.

1. GET  /api/auth/nonce?wallet=…  -> a message containing an HMAC-signed, 10-minute nonce.
2. Wallet signs the message bytes (ed25519, signMessage in wallet-adapter).
3. POST /api/auth/verify          -> checks nonce + signature, returns a session token.
Session tokens are HS256 JWTs (sub = wallet) sent as `Authorization: Bearer …`.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time

import jwt
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .adapters.world_chain import b58decode
from .config import settings
from .db import get_db
from .models import User

NONCE_TTL = 600


def _secret() -> bytes:
    if not settings.SESSION_SECRET:
        raise HTTPException(503, "Sign-in is not configured yet.")
    return settings.SESSION_SECRET.encode()


def valid_wallet(w: str) -> bool:
    try:
        return 32 <= len(w) <= 44 and len(b58decode(w)) == 32
    except ValueError:
        return False


def make_nonce(wallet: str) -> tuple[str, str]:
    exp = int(time.time()) + NONCE_TTL
    rnd = secrets.token_hex(8)
    body = f"{wallet}.{exp}.{rnd}"
    mac = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()[:32]
    token = f"{exp}.{rnd}.{mac}"
    message = (f"Sign in to {settings.APP_NAME}\n\nWallet: {wallet}\nNonce: {token}\n\n"
               "This request will not trigger a transaction or cost anything.")
    return token, message


def check_signature(wallet: str, token: str, message: str, signature: str) -> None:
    try:
        exp_s, rnd, mac = token.split(".")
        exp = int(exp_s)
    except ValueError:
        raise HTTPException(400, "Bad sign-in request.")
    good = hmac.new(_secret(), f"{wallet}.{exp}.{rnd}".encode(), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(good, mac) or exp < time.time():
        raise HTTPException(401, "Sign-in expired. Try again.")
    if f"Nonce: {token}" not in message or f"Wallet: {wallet}" not in message:
        raise HTTPException(400, "Bad sign-in message.")
    try:
        sig = b58decode(signature) if not signature.endswith("=") and len(signature) < 100 else base64.b64decode(signature)
        Ed25519PublicKey.from_public_bytes(b58decode(wallet)).verify(sig, message.encode())
    except (InvalidSignature, ValueError):
        raise HTTPException(401, "Signature didn't match this wallet.")


def issue_session(wallet: str) -> str:
    exp = int(time.time()) + settings.SESSION_DAYS * 86400
    return jwt.encode({"sub": wallet, "exp": exp}, _secret(), algorithm="HS256")


def _wallet_from(authorization: str | None) -> str | None:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    try:
        return jwt.decode(authorization[7:].strip(), _secret(), algorithms=["HS256"])["sub"]
    except jwt.PyJWTError:
        return None


def current_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> User:
    w = _wallet_from(authorization)
    if not w:
        raise HTTPException(401, "Connect your wallet to continue.")
    u = db.scalar(select(User).where(User.wallet == w))
    if not u:
        raise HTTPException(401, "Connect your wallet to continue.")
    return u


def optional_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> User | None:
    w = _wallet_from(authorization) if settings.SESSION_SECRET else None
    return db.scalar(select(User).where(User.wallet == w)) if w else None
