"""pally-indexer: scans World on Solana every 15s and writes markets + live prices to Postgres.

Runs on the VPS under pm2 (not serverless), so the API only ever reads Postgres.
    .venv/bin/python -m app.indexer
Only rows whose content changed are written.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .adapters.world_chain import world_chain as w
from .config import settings
from .db import SessionLocal, init_db
from .logs import log_event, setup_logging
import re

import httpx

from . import hub as hub_mod
from .schedule import schedule
from .settle import settle
from . import world_api
from .schedule import team_keys, world_keys
from .models import KV, MarketCache, TeamLogo, WindowPtb

INTERVAL = 15
setup_logging(settings.LOG_LEVEL)
log = logging.getLogger("pally.indexer")
_hashes: dict[str, str] = {}


def _row(m) -> dict:  # noqa: ANN001
    d = m.to_dict()
    return {"id": m.id, "yes_mint": m.extra["yes_mint"], "no_mint": m.extra["no_mint"], "category": m.extra["category"],
            "league": m.extra.get("league"), "updown_asset": m.extra.get("updown_asset"), "question": m.question,
            "end_date": m.end_date, "has_price": m.outcomes[0].price is not None, "last_traded_at": m.extra.get("last_traded_at"),
            "volume": m.volume, "data": json.dumps(d, separators=(",", ":"), default=str)}


async def backfill_prices(n: int = 40) -> None:
    """Last trade from each market's own token history for markets the program-wide scan hasn't priced."""
    now = time.time()
    todo = [m for m in w._markets.values() if m["yes_mint"] not in w._last and now - m.get("px_checked", 0) > 1800][:n]
    sem = asyncio.Semaphore(6)

    async def one(m: dict) -> None:
        async with sem:
            try:
                await w._price_for(m)
            except Exception:  # noqa: BLE001
                pass
    if todo:
        await asyncio.gather(*(one(m) for m in todo))


STATS = {"day": "", "cycles": 0, "write_tx": 0, "rows": 0}
LOGOS: dict[str, str | None] = {}          # team -> TheSportsDB badge (None = none found); last resort
WORLD_LOGOS: dict[str, str] = {}           # team -> World's own image (m.world.xyz/<league>/<team>.png)
_TEAM_RES = (re.compile(r"scored in (.+?)(?: vs\.? | @ | at | v )", re.I), re.compile(r"^Will (?:the )?(.+?) (?:win|be|make|reach|finish)\b", re.I))


def team_of(question: str) -> str | None:
    for rx in _TEAM_RES:
        mt = rx.search(question)
        if mt:
            t = mt.group(1).strip(" ?")
            return t if 2 <= len(t) <= 60 and not t.lower().startswith(("more than", "this ", "a ", "the ")) else None
    return None


def learn_world_logos(markets: list) -> None:
    """World's own team images, learned from its markets that have one ("Will EDM Oilers win?" -> nhl/edmo.png),
    reused for that team's markets where World only set a generic icon (totals lines, etc.)."""
    for m in markets:
        img = m.image or ""
        if img.startswith("https://m.world.xyz/") and "/img/" not in img and m.extra.get("category") == "sports":
            t = team_of(m.question)
            if t:
                WORLD_LOGOS.setdefault(t, img)


def _needs_logo(m) -> bool:  # noqa: ANN001
    img = m.image or ""
    return m.extra.get("category") == "sports" and (not img or "/img/" in img)


WORLD_LEAGUE = {"NHL": "nhl", "NFL": "nfl", "NBA": "nba", "MLB": "mlb", "WNBA": "wnba",
                "College Basketball": "ncaambb", "College Football": "ncaafb"}


def world_guess(team: str, league: str | None) -> str | None:
    """World's image path for a US team: city initial + first 3 letters of the nickname ("EDM Oilers" -> nhl/eoil.png)."""
    code = WORLD_LEAGUE.get(league or "")
    parts = team.split()
    if not code or len(parts) < 2:
        return None
    return f"https://m.world.xyz/{code}/{parts[0][0].lower()}{re.sub(r'[^a-z]', '', parts[-1].lower())[:3]}.png"


async def resolve_logos(markets: list, per_cycle: int = 24) -> None:
    """TheSportsDB badge per team, fetched once and cached in Postgres. Nickname search ("EDM Oilers" -> "Oilers")."""
    todo: dict[str, str | None] = {}
    for m in markets:
        if _needs_logo(m):
            t = team_of(m.question)
            if t and t not in WORLD_LOGOS and t not in LOGOS and t not in todo:
                todo[t] = m.extra.get("league")
        if len(todo) >= per_cycle:
            break
    if not todo:
        return
    async with httpx.AsyncClient(timeout=8) as c:
        sportsdb_left = 4                                     # free key: keep TheSportsDB calls few per cycle
        for team, league in todo.items():
            # 1) World's own image, from its website's image host.
            g = world_guess(team, league)
            if g:
                try:
                    r = await c.head(g)
                    if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/"):
                        WORLD_LOGOS[team] = g
                        with SessionLocal() as db:
                            db.merge(TeamLogo(team=team, badge=g, source="world"))
                            db.commit()
                        continue
                except httpx.HTTPError:
                    pass
            # 2) TheSportsDB badge as the last resort.
            if sportsdb_left <= 0:
                continue
            sportsdb_left -= 1
            query = re.sub(r"^[A-Z]{2,4} ", "", team)       # drop the city code World prefixes
            badge = None
            try:
                r = await c.get(f"https://www.thesportsdb.com/api/v1/json/{settings.THESPORTSDB_KEY}/searchteams.php", params={"t": query})
                teams = (r.json().get("teams") or []) if r.status_code == 200 else None
                if teams is None:
                    continue                                  # rate-limited/unavailable: retry another cycle
                badge = next((x.get("strBadge") for x in teams if x.get("strBadge")), None)
            except (httpx.HTTPError, ValueError):
                continue
            LOGOS[team] = badge
            with SessionLocal() as db:
                db.merge(TeamLogo(team=team, badge=badge))
                db.commit()
            await asyncio.sleep(2.2)                          # free key: ~30 requests/min


def apply_logos(markets: list) -> None:
    for m in markets:
        if _needs_logo(m):
            t = team_of(m.question) or ""
            b = WORLD_LOGOS.get(t) or LOGOS.get(t)
            if b:
                m.image = b


HUB = {"at": 0.0}
OVERLAY = {"at": 0.0, "ok": None}


async def overlay_quotes() -> None:
    """Live bid/ask from World's catalog (needs WORLD_API_KEY): buy prices per outcome, keyed by YES mint."""
    from .adapters.world import parse_market, world
    cursor, n, now = None, 0, time.time()
    for _ in range(60):
        rows, cursor = await world.fetch_page(cursor, 100)
        for raw in rows:
            pm = parse_market(raw)
            ym = pm.extra.get("yes_mint")
            if ym:
                ya, na = pm.extra.get("yes_ask"), pm.extra.get("no_ask")
                w.quotes[ym] = (ya if ya and 0 < ya < 1 else None, na if na and 0 < na < 1 else None, now)
                n += 1
        if not cursor:
            break
    log_event(log, "quotes_overlay", markets=n)
SETTLED = {"at": 0.0}
URI_SAVED = {"at": 0.0}
CREATED: dict[str, int] = {}               # market id -> creation block time (for game assignment)


async def fetch_created(markets: list, budget: int = 40) -> None:
    """Creation time of World win markets: the oldest signature on the market account. Cached forever."""
    todo = [m.id for m in markets if m.extra.get("category") == "sports" and hub_mod._ML.match(m.question.strip()) and m.id not in CREATED][:budget]
    sem = asyncio.Semaphore(4)

    async def one(mid: str) -> None:
        async with sem:
            try:
                sigs = await w.rpc("getSignaturesForAddress", [mid, {"limit": 1000}])
                if sigs:
                    CREATED[mid] = sigs[-1].get("blockTime") or 0
            except Exception:  # noqa: BLE001
                pass
    await asyncio.gather(*(one(x) for x in todo))
    if todo:
        with SessionLocal() as db:
            db.merge(KV(key="created", value=json.dumps(CREATED)))
            db.commit()


def write_hub(markets: list) -> None:
    """Games + events, rebuilt every 120s into kv['hub'] (one row; /api/hub reads it)."""
    # Everything known in Postgres (full questions survive restarts), overridden by this cycle's fresh copies.
    from .adapters.db_cache import _market
    with SessionLocal() as db:
        cached = {mid: data for mid, data in db.execute(select(MarketCache.id, MarketCache.data))}
    merged = {mid: _market(d) for mid, d in cached.items()}
    for m in markets:
        if not m.extra.get("hidden") and (m.question or "").strip():
            old_m = merged.get(m.id)
            if old_m is None or not (old_m.question.startswith("Will ") and not m.question.startswith("Will ")):
                merged[m.id] = m
    h = hub_mod.build([m for m in merged.values() if m.accepting_orders], schedule.games, CREATED)
    h["games"] = h["games"][:200]
    with SessionLocal() as db:
        db.merge(KV(key="hub", value=json.dumps(h, separators=(",", ":"), default=str)))
        db.commit()


def store_ptb(market_id: str, price: float, publish_time: int) -> None:
    """Persist a window's price to beat once; never overwritten."""
    with SessionLocal() as db:
        ins = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
        db.execute(ins(WindowPtb).values(market_id=market_id, price=price, publish_time=publish_time).on_conflict_do_nothing(index_elements=["market_id"]))
        db.commit()


def write(markets: list, open_ids: set[str]) -> tuple[int, int]:
    rows = [_row(m) for m in markets if m.accepting_orders and m.extra.get("yes_mint") and not m.extra.get("hidden")]
    changed = []
    for r in rows:
        h = hashlib.sha1(r["data"].encode()).hexdigest()
        if _hashes.get(r["id"]) != h:
            changed.append(r)
            _hashes[r["id"]] = h
    # Remove only markets that are gone on-chain (account closed = settled) or past their close time.
    closed_now = {m.id for m in markets if not m.accepting_orders or m.extra.get("hidden")}
    gone = [k for k in list(_hashes) if k not in open_ids or k in closed_now]
    with SessionLocal() as db:
        now_ = datetime.now(timezone.utc)
        ins = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
        for i in range(0, len(changed), 400):
            chunk = [{**r, "updated_at": now_} for r in changed[i:i + 400]]
            stmt = ins(MarketCache).values(chunk)
            stmt = stmt.on_conflict_do_update(index_elements=["id"], set_={k: getattr(stmt.excluded, k) for k in chunk[0] if k != "id"})
            db.execute(stmt)
        if gone:
            db.execute(delete(MarketCache).where(MarketCache.id.in_(gone)))
            for k in gone:
                _hashes.pop(k, None)
        if changed or gone:
            kv = db.get(KV, "indexer") or KV(key="indexer", value="")
            kv.value = json.dumps({"at": int(time.time()), "markets": len(rows)})
            db.merge(kv)
        db.commit()
    return len(changed), len(gone)


API_STATE = {"fails": 0}
SERIES: dict = {"at": 0.0, "list": []}


def apply_live(games: list[dict], markets: list | None = None) -> None:
    """Match each game to its fixture in the league schedule feed: real club logos (all games), plus live state and
    score (games in progress). Team markets in those games get the same logo."""
    by_league: dict[str, list[dict]] = {}
    for f in schedule.games:
        by_league.setdefault(f["league"], []).append(f)
    logo_for: dict[str, str] = {}
    for g in games:
        wk = [world_keys(t) for t in g["teams"]]
        g_start = g.get("start_time") or ""
        for f in by_league.get(g.get("league") or "", []):
            tk = [team_keys(t["t"]) for t in f["teams"]]
            m0, m1 = bool(wk[0] & (tk[0] | tk[1])), bool(wk[1] & (tk[0] | tk[1]))
            # Both names match, or one matches and the kick-off is the same (names differ: "NC State" vs "North Carolina State").
            same_time = bool(g_start and f.get("start")) and abs(datetime.fromisoformat(g_start).timestamp()
                                                                  - datetime.fromisoformat(f["start"].replace("Z", "+00:00")).timestamp()) <= 2 * 3600
            if not ((m0 and m1) or ((m0 or m1) and same_time)):
                continue
            home_first = bool(wk[0] & tk[0]) if m0 else not bool(wk[1] & tk[0])
            pair = [f["teams"][0], f["teams"][1]] if home_first else [f["teams"][1], f["teams"][0]]
            for i, side in enumerate(pair):
                t = side["t"]
                if t.get("logo"):
                    g["logos"][i] = {"name": g["teams"][i], "logo": t["logo"], "abbr": t.get("abbreviation") or g["logos"][i]["abbr"],
                                     "color": ("#" + t["color"]) if t.get("color") else None}
                    logo_for[g["teams"][i].lower()] = t["logo"]
                    if i < len(g["main"]) and g["main"][0]["name"] == g["teams"][0]:
                        pass
            for leg in g["main"]:
                if leg["name"].lower() in logo_for:
                    leg["image"] = logo_for[leg["name"].lower()]
            if f["state"] == "in":
                sc = [pair[0].get("score"), pair[1].get("score")]
                g.update(status="live", score=f"{sc[0]}-{sc[1]}", period=f.get("detail"), elapsed=f.get("clock"))
            elif f["state"] == "post":
                g["status"] = "ended"
            break
    if markets:
        for m in markets:
            t = (m.extra.get("outcome_title") or "").lower()
            if t in logo_for and m.extra.get("category") == "sports":
                m.image = logo_for[t]


async def api_cycle() -> tuple[int, int, int]:
    """Official World catalog -> market rows + sportsbook hub. Raises on failure (caller falls back to on-chain)."""
    events = await world_api.fetch_events()
    ms, hub = world_api.build(events)
    if len(ms) < 50:
        raise RuntimeError(f"catalog returned only {len(ms)} markets")
    try:
        await asyncio.wait_for(schedule.refresh(), timeout=20)
    except asyncio.TimeoutError:
        pass
    apply_live(hub["games"], ms)
    if time.monotonic() - SERIES["at"] > 600 or not SERIES["list"]:
        try:
            SERIES["list"] = await world_api.fetch_series()
            SERIES["at"] = time.monotonic()
        except Exception as e:  # noqa: BLE001
            log.warning("series fetch failed: %s", str(e)[:150])
    hub["leagues"] = world_api.leagues(SERIES["list"], ms, schedule.league_logos)
    hub["games"] = [g for g in hub["games"] if g["status"] != "ended"][:250]
    for g in hub["games"]:
        g["lines"] = []                                  # the game's markets are its 1-X-2 legs
    for ev in hub["events"]:
        ev["all"] = ev["all"][:40]
    open_ids = {m.id for m in ms}
    changed, gone = await asyncio.to_thread(write, ms, open_ids)

    def save_hub() -> None:
        with SessionLocal() as db:
            db.merge(KV(key="hub", value=json.dumps(hub, separators=(",", ":"), default=str)))
            db.commit()
    await asyncio.to_thread(save_hub)
    if time.monotonic() - SETTLED["at"] > 300:
        SETTLED["at"] = time.monotonic()
        try:
            with SessionLocal() as db:
                n = await asyncio.wait_for(settle(db, w.resolution, open_ids), timeout=60)
            if n:
                log_event(log, "settled", markets=n)
        except Exception as e:  # noqa: BLE001
            log.warning("settle failed: %s", e)
    return len(ms), changed, gone


async def main() -> None:
    init_db()
    # First cycle loads everything (metadata from cache or World), then steady-state budgets.
    w.budget.update({"uri": 90.0, "tx_first": 20.0, "tx": 5.0, "uri_batch": 6000, "meta_batch": 8000})
    first = True
    # Warm the change-detector from what's already stored, so a restart doesn't rewrite everything.
    with SessionLocal() as db:
        for mid, data in db.execute(select(MarketCache.id, MarketCache.data)):
            _hashes[mid] = hashlib.sha1(data.encode()).hexdigest()
        for r in db.scalars(select(WindowPtb)):
            w._ptb[r.market_id] = (r.price, r.publish_time)
        kvu = db.get(KV, "uri_cache")
        if kvu:
            w.uri_cache.update(json.loads(kvu.value))
        kv = db.get(KV, "created")
        if kv:
            CREATED.update({k: int(v) for k, v in json.loads(kv.value).items()})
        for r in db.scalars(select(TeamLogo)):
            if r.source == "world" and r.badge:
                WORLD_LOGOS[r.team] = r.badge
            else:
                LOGOS[r.team] = r.badge
    w.ptb_store = store_ptb
    while True:
        t0 = time.monotonic()
        if settings.MARKET_SOURCE == "world_api" and settings.WORLD_API_KEY:
            try:
                n, changed, gone = await asyncio.wait_for(api_cycle(), timeout=120)
                API_STATE["fails"] = 0
                log_event(log, "cycle", source="world_api", markets=n, changed=changed, removed=gone, s=round(time.monotonic() - t0, 1))
                await asyncio.sleep(max(1.0, 20 - (time.monotonic() - t0)))
                continue
            except Exception as e:  # noqa: BLE001
                API_STATE["fails"] += 1
                if API_STATE["fails"] < 3:
                    # One slow or failed cycle: keep the last good (priced) catalog and retry soon, rather than
                    # replacing it with the unpriced on-chain reader for a whole scan.
                    log.warning("world_api cycle failed (%d), keeping last good data: %s", API_STATE["fails"], repr(e)[:200])
                    await asyncio.sleep(10)
                    continue
                log.warning("world_api cycle failed (%d), using on-chain reader: %s", API_STATE["fails"], repr(e)[:200])
        try:
            w._refreshed = 0.0
            await w.refresh()
            if first:
                w.budget.update({"uri": 5.0, "uri_batch": 300, "meta_batch": 1500})
                first = False
            if time.monotonic() - URI_SAVED["at"] > 600 and w.uri_cache:
                with SessionLocal() as db:
                    db.merge(KV(key="uri_cache", value=json.dumps(w.uri_cache, separators=(",", ":"))))
                    db.commit()
                URI_SAVED["at"] = time.monotonic()
            t1 = time.monotonic()
            try:
                await asyncio.wait_for(backfill_prices(16), timeout=6)
            except asyncio.TimeoutError:
                pass
            t2 = time.monotonic()
            ms = [w._to_market(a, m) for a, m in list(w._markets.items())]
            learn_world_logos(ms)
            try:
                await asyncio.wait_for(resolve_logos(ms), timeout=20)
            except asyncio.TimeoutError:
                pass
            apply_logos(ms)
            try:
                await asyncio.wait_for(schedule.refresh(), timeout=25)
                await asyncio.wait_for(fetch_created(ms), timeout=15)
            except asyncio.TimeoutError:
                pass
            if settings.WORLD_API_KEY and settings.PRICE_OVERLAY and time.monotonic() - OVERLAY["at"] > 60:
                OVERLAY["at"] = time.monotonic()
                try:
                    await asyncio.wait_for(overlay_quotes(), timeout=40)
                    OVERLAY["ok"] = True
                except Exception as e:  # noqa: BLE001
                    if OVERLAY["ok"] is not False:
                        log.warning("quotes overlay unavailable: %s", str(e)[:200])
                    OVERLAY["ok"] = False
            if time.monotonic() - SETTLED["at"] > 300:
                SETTLED["at"] = time.monotonic()
                try:
                    with SessionLocal() as db:
                        n = await asyncio.wait_for(settle(db, w.resolution, set(w._all)), timeout=60)
                    if n:
                        log_event(log, "settled", markets=n)
                except Exception as e:  # noqa: BLE001
                    log.warning("settle failed: %s", e)
            if time.monotonic() - HUB["at"] > 120 or not HUB["at"]:
                await asyncio.to_thread(write_hub, ms)
                HUB["at"] = time.monotonic()
            changed, gone = await asyncio.to_thread(write, ms, set(w._all))
            day = time.strftime("%Y-%m-%d", time.gmtime())
            if STATS["day"] != day:
                if STATS["day"]:
                    # Neon compute hours themselves are on the Neon dashboard (needs a Neon API key to automate);
                    # this is what Pally sends it: any write more often than every ~5 min keeps compute awake.
                    log_event(log, "daily_db_usage", **STATS)
                STATS.update(day=day, cycles=0, write_tx=0, rows=0)
            STATS["cycles"] += 1
            STATS["write_tx"] += 1 if (changed or gone) else 0
            STATS["rows"] += changed + gone
            log_event(log, "cycle", markets=len(ms), changed=changed, removed=gone, priced=sum(1 for m in ms if m.outcomes[0].price is not None),
                      scan_s=round(t1 - t0, 1), backfill_s=round(t2 - t1, 1), write_s=round(time.monotonic() - t2, 1), s=round(time.monotonic() - t0, 1))
        except Exception as e:  # noqa: BLE001
            log.exception("cycle failed: %s", e)
        await asyncio.sleep(max(1.0, INTERVAL - (time.monotonic() - t0)))


if __name__ == "__main__":
    asyncio.run(main())
