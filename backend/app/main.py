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
from .routers import devnet, markets, ramp, social, wallet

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


for r in (markets.router, social.router, ramp.router, devnet.router, wallet.router):
    app.include_router(r)


# ------------------------------------------------------------------ link previews
# /c/<call id> and /x/<challenge slug> return the SPA with Open Graph / Twitter tags pointing at the share card.
import html as _html  # noqa: E402

import httpx  # noqa: E402
from fastapi.responses import HTMLResponse  # noqa: E402

from .db import SessionLocal  # noqa: E402
from .models import Call, Fvf, User  # noqa: E402

_INDEX: dict[str, tuple[float, str]] = {}


async def _index_html(origin: str) -> str:
    hit = _INDEX.get(origin)
    if hit and time.monotonic() - hit[0] < 120:
        return hit[1]
    async with httpx.AsyncClient(timeout=8) as c:
        r = await c.get(f"{origin}/index.html")
    body = r.text if r.status_code == 200 else "<!doctype html><html><head></head><body><div id=root></div></body></html>"
    _INDEX[origin] = (time.monotonic(), body)
    return body


def _who(u: User | None) -> str:
    return f"@{u.handle}" if u and u.handle else (f"{u.wallet[:4]}…{u.wallet[-4:]}" if u else "someone")


async def _preview(request: Request, title: str, desc: str, image: str) -> HTMLResponse:
    origin = f"{request.headers.get('x-forwarded-proto', request.url.scheme)}://{request.headers.get('host', request.url.netloc)}"
    page = await _index_html(origin)
    t, d, img, url = (_html.escape(x, quote=True) for x in (title, desc, f"{origin}{image}", f"{origin}{request.url.path}"))
    tags = (f'<meta property="og:type" content="website"><meta property="og:site_name" content="{settings.APP_NAME}">'
            f'<meta property="og:title" content="{t}"><meta property="og:description" content="{d}">'
            f'<meta property="og:image" content="{img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
            f'<meta property="og:url" content="{url}"><meta name="twitter:card" content="summary_large_image">'
            f'<meta name="twitter:title" content="{t}"><meta name="twitter:description" content="{d}"><meta name="twitter:image" content="{img}">')
    page = re.sub(r'<meta (?:property="og:|name="twitter:)[^>]*>\s*', "", page)        # drop the landing page's default card
    page = re.sub(r'<meta name="description"[^>]*>', f'<meta name="description" content="{d}">', page, count=1)
    page = re.sub(r"<title>.*?</title>", f"<title>{t}</title>", page, count=1, flags=re.S).replace("</head>", tags + "</head>", 1)
    return HTMLResponse(page, headers={"Cache-Control": "public, max-age=30, s-maxage=30"})


@app.get("/c/{call_id}", include_in_schema=False)
async def call_preview(call_id: str, request: Request) -> HTMLResponse:
    with SessionLocal() as db:
        c = db.get(Call, int(call_id)) if call_id.isdigit() else None
        u = db.get(User, c.user_id) if c else None
    if not c:
        return await _preview(request, f"{settings.APP_NAME} — call it, copy it, fade it", "Social prediction markets on Solana.", "/og/c/0")
    return await _preview(request, f"{_who(u)} called {c.outcome_label} · {settings.APP_NAME}",
                          f"{c.question} — copy it or fade it on {settings.APP_NAME}.", f"/og/c/{c.id}")


@app.get("/x/{slug}", include_in_schema=False)
async def fvf_preview(slug: str, request: Request) -> HTMLResponse:
    from sqlalchemy import select
    with SessionLocal() as db:
        f = db.scalar(select(Fvf).where(Fvf.share_slug == slug))
        u = db.get(User, f.creator_id) if f else None
    if not f:
        return await _preview(request, f"{settings.APP_NAME} challenge", "Friend vs friend on Solana prediction markets.", "/og/x/none")
    return await _preview(request, f"{_who(u)} challenged you · {settings.APP_NAME}",
                          f"{f.question} — ${f.stake:g} each side. Take the other side?", f"/og/x/{f.share_slug}")
