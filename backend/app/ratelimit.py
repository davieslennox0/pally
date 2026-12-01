"""In-process sliding-window rate limiter (per instance). Swap for a shared store when scaling out."""
from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)


def client_ip(request: Request) -> str:
    """Vercel sets x-vercel-forwarded-for / x-real-ip at its edge (clients can't override them)."""
    for h in ("x-vercel-forwarded-for", "x-real-ip"):
        v = request.headers.get(h, "").split(",")[0].strip()
        if v:
            return v
    return request.client.host if request.client else "0.0.0.0"


def check(key: str, limit: int, window: float) -> None:
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and now - q[0] > window:
            q.popleft()
        if len(q) >= limit:
            retry = max(1, int(window - (now - q[0])))
            raise HTTPException(429, detail="Slow down — too many requests.", headers={"Retry-After": str(retry)})
        q.append(now)
        if len(_hits) > 50_000:  # crude memory guard
            for k in list(_hits)[:10_000]:
                if not _hits[k]:
                    del _hits[k]


def blocked(key: str, limit: int, window: float) -> bool:
    """True when `key` already used up `limit` hits in `window` (peek; does not count a hit)."""
    now = time.monotonic()
    with _lock:
        q = _hits.get(key)
        if not q:
            return False
        while q and now - q[0] > window:
            q.popleft()
        return len(q) >= limit


def limiter(name: str, limit: int, window: float):  # noqa: ANN201
    """FastAPI dependency: `Depends(limiter("orders", 20, 60))` keyed by client IP."""
    def dep(request: Request) -> None:
        check(f"{name}:{client_ip(request)}", limit, window)
    return dep
