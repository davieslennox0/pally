from __future__ import annotations

import logging
import re
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .config import settings
from .db import init_db
from .logs import log_event, setup_logging
from .routers import markets, social

setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally")


@asynccontextmanager
async def lifespan(app: FastAPI):  # noqa: ANN201, ARG001
    init_db()
    log_event(log, "startup", adapter=settings.ADAPTER, trading=settings.trading_live, sign_in=bool(settings.SESSION_SECRET))
    yield


app = FastAPI(title=settings.APP_NAME, version="0.1.0", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")

_PUBLIC_CACHE = re.compile(r"^/api/(config|hub|markets(/[A-Za-z0-9]+)?|prices/live|leaderboard)$")


@app.middleware("http")
async def access_log(request: Request, call_next):  # noqa: ANN001, ANN201
    t0 = time.perf_counter()
    try:
        resp = await call_next(request)
    except Exception:
        log.exception("unhandled", extra={"fields": {"path": request.url.path}})
        return JSONResponse({"detail": "Something went wrong."}, status_code=500)
    if request.url.path != "/api/health":
        log_event(log, "http", method=request.method, path=request.url.path, status=resp.status_code,
                  ms=round((time.perf_counter() - t0) * 1000, 1))
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    if (request.method == "GET" and resp.status_code == 200 and "cache-control" not in resp.headers
            and _PUBLIC_CACHE.match(request.url.path) and not request.headers.get("authorization")):
        ttl = 2 if request.url.path == "/api/prices/live" else 15
        resp.headers["Cache-Control"] = f"public, max-age={ttl}, s-maxage={ttl}, stale-while-revalidate=120"
    return resp


@app.get("/api/health")
def health() -> dict:
    return {"ok": True}


for r in (markets.router, social.router):
    app.include_router(r)
