"""World's official API (api.world.xyz): events with nested markets, live bid/ask, official titles, kick-off times,
Up/Down price to beat. Server-side only; the key never leaves the server.

build() turns one events snapshot into
  - Market rows (same ids as the on-chain reader: World's marketLedger), and
  - the sportsbook hub: games (1-X-2 with kick-off) and events (ranked outcomes or yes/no).
"""
from __future__ import annotations

import logging
import re
import time
from datetime import datetime, timezone

import httpx

from .adapters.base import Market, Outcome
from .config import key_headers, settings
from .schedule import PRIORITY, SLUG

log = logging.getLogger("pally.world_api")

API = "https://api.world.xyz/api/v1"
CASH_MINT = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH"
UA = "Pally/1.0 (+https://pally-alpha.vercel.app)"   # Cloudflare in front of World refuses some default client UAs

LEAGUE = {
    "WXEPL": "Premier League", "WXUCL": "Champions League", "WXLIG": "LaLiga", "WXSERIEA": "Serie A",
    "WXBUNDESLIGA": "Bundesliga", "WXLIGUE1": "Ligue 1", "WXMLS": "MLS", "WXFIFAWC": "World Cup 2026",
    "WXUEFANATIONS": "Nations League", "WXNFL": "NFL", "WXNBA": "NBA", "WXNHL": "NHL", "WXMLB": "MLB",
    "WXNCAAMBB": "College Basketball", "WXNCAAFB": "College Football", "WXUFC": "UFC", "WXF1": "Formula 1",
    "WXATP": "ATP", "WXWTA": "WTA", "WXPGA": "Golf", "WXCYC": "Cycling", "WXPOKER": "Poker",
}
_SUFFIX = re.compile(r"(CHAMP|CONF|MOVE|MATCH|FIGHT|CC|DC|[MW]\d\d)$")
CATEGORY = {"sports": "sports", "crypto": "crypto", "politics": "politics", "economics": "economy", "finance": "economy",
            "culture": "culture", "weather": "weather"}
_UD = re.compile(r"^WX(BTC|ETH|SOL|XRP|HYPE)(5M|15M|60M)$")
_PTB = re.compile(r"Price to beat:\s*\$?([\d,]+(?:\.\d+)?)", re.I)
SOCCER = {"Premier League", "Champions League", "LaLiga", "Serie A", "Bundesliga", "Ligue 1", "MLS", "World Cup 2026", "Nations League"}
LEAGUE_SLUG = {"Premier League": "epl", "Champions League": "ucl", "LaLiga": "laliga", "Serie A": "serie-a", "Bundesliga": "bundesliga",
               "Ligue 1": "ligue-1", "MLS": "mls", "World Cup 2026": "world-cup", "Nations League": "nations-league", "NFL": "nfl",
               "NBA": "nba", "NHL": "nhl", "MLB": "mlb", "College Basketball": "ncaab", "College Football": "cfb", "UFC": "ufc",
               "Formula 1": "f1", "ATP": "atp", "WTA": "wta", "Golf": "golf", "Cycling": "cycling", "Poker": "poker"}
SPORT_OF = {**{l: "Football" for l in ["Premier League", "Champions League", "LaLiga", "Serie A", "Bundesliga", "Ligue 1", "MLS", "World Cup 2026", "Nations League"]},
            "NFL": "American football", "College Football": "American football", "NBA": "Basketball", "College Basketball": "Basketball",
            "NHL": "Hockey", "MLB": "Baseball", "UFC": "MMA", "Formula 1": "Motorsport", "ATP": "Tennis", "WTA": "Tennis",
            "Golf": "Golf", "Cycling": "Cycling", "Poker": "Poker"}


def headers() -> dict[str, str]:
    return {"accept": "application/json", "user-agent": UA, **key_headers(settings.WORLD_API_KEY, settings.WORLD_API_KEY_HEADER or "x-api-key")}


async def fetch_events(client: httpx.AsyncClient | None = None) -> list[dict]:
    """All active events with their markets (cursor pagination, 200 per page)."""
    own = client is None
    c = client or httpx.AsyncClient(timeout=30)
    try:
        out: list[dict] = []
        cursor = None
        for _ in range(40):
            params = {"withNestedMarkets": "true", "status": "active", "limit": 200}
            if cursor:
                params["cursor"] = cursor
            r = await c.get(f"{API}/events", params=params, headers=headers())
            r.raise_for_status()
            d = r.json()
            evs = d.get("events") or []
            out += evs
            cursor = d.get("cursor")
            if not cursor or not evs:
                break
        return out
    finally:
        if own:
            await c.aclose()


def _f(v) -> float | None:  # noqa: ANN001
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if 0 < x < 1 else None


def _iso(ts) -> str | None:  # noqa: ANN001
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat() if ts and int(ts) < 4_000_000_000 else None


def _league(series: str) -> str | None:
    """WXEPLCHAMP -> Premier League, WXNHLCONF -> NHL, WXF1DC -> Formula 1, WXFIFAWCM26 -> World Cup 2026, WXUFCFIGHT -> UFC."""
    if series in LEAGUE:
        return LEAGUE[series]
    base = series
    for _ in range(2):
        base = _SUFFIX.sub("", base)
        if base in LEAGUE:
            return LEAGUE[base]
    return None


def _usd(v) -> float:  # noqa: ANN001
    try:
        return round(int(v) / 1e6, 2)      # CASH base units (6 decimals)
    except (TypeError, ValueError):
        return 0.0


def _question(e: dict, m: dict, n: int) -> str:
    t = (m.get("title") or "").strip()
    if t.endswith("?"):
        return t
    et = (e.get("title") or "").strip()
    if n == 1:
        return et if et.endswith("?") else f"{et}: {t}" if t and t != et else et
    is_game = (e.get("category") or "").lower() == "sports" and " vs " in et and "futures" not in (e.get("tags") or [])
    if is_game:
        return f"Will {et} end in a draw?" if t.lower() == "draw" else f"Will {t} win?"
    return f"{t}: {et}"


_OUTCOME_Q = re.compile(r"^(?:Does|Will|Is|Can)\s+(.+?)\s+(?:win|finish|be|become|make|reach|get)\b", re.I)


def _outcome_name(m: dict) -> str:
    """Event outcome label: "Does Max Verstappen win the 2026 Drivers' Championship?" -> "Max Verstappen"."""
    t = (m.get("title") or "").strip()
    mt = _OUTCOME_Q.match(t) if t.endswith("?") else None
    return mt.group(1).strip() if mt else t


def build(events: list[dict]) -> tuple[list[Market], dict]:
    now = time.time()
    markets: list[Market] = []
    games: list[dict] = []
    hub_events: list[dict] = []
    for e in events:
        series = e.get("seriesTicker") or ""
        cat = CATEGORY.get((e.get("category") or "").lower(), "economy")
        league = _league(series) if cat == "sports" else None
        ud = _UD.match(series)
        rows = []
        for m in e.get("markets") or []:
            acc = (m.get("accounts") or {}).get(CASH_MINT) or {}
            if not (acc.get("yesMint") and acc.get("noMint") and acc.get("marketLedger")) or m.get("status") not in (None, "active"):
                continue
            ya, na = _f(m.get("yesAsk")), _f(m.get("noAsk"))
            yb, nb = _f(m.get("yesBid")), _f(m.get("noBid"))
            ptb = None
            if ud:
                pm = _PTB.search(m.get("yesSubTitle") or "") or _PTB.search(e.get("subtitle") or "")
                ptb = float(pm.group(1).replace(",", "")) if pm else None
            close = m.get("closeTime")
            open_ = not close or close > now
            label_y, label_n = ("Up", "Down") if ud else ("Yes", "No")
            mk = Market(
                venue="world", id=acc["marketLedger"], question=_question(e, m, len(e.get("markets") or [])),
                slug=m.get("ticker"), image=m.get("imageUrl") or e.get("imageUrl") or None,
                end_date=_iso(close), volume=_usd(m.get("volume")), volume_24h=_usd(m.get("volume24hFp")), liquidity=0.0,
                outcomes=[Outcome(label_y, "YES", acc["yesMint"], ya), Outcome(label_n, "NO", acc["noMint"], na)],
                active=open_, closed=not open_, accepting_orders=open_ and bool(acc.get("isInitialized", True)),
                event_title=e.get("title"),
                extra={
                    "category": "crypto" if ud else cat, "league": league, "ticker": m.get("ticker"), "event_ticker": e.get("ticker"),
                    "series": series, "market_ledger": acc["marketLedger"], "yes_mint": acc["yesMint"], "no_mint": acc["noMint"],
                    "settlement_mint": CASH_MINT, "yes_bid": yb, "yes_ask": ya, "no_bid": nb, "no_ask": na,
                    "price_kind": "quote", "last_traded_at": int(m.get("updatedAt") or 0) or None,
                    "start_time": _iso(m.get("openTime")), "close_time": _iso(close),
                    "updown_asset": ud.group(1) if ud else None, "window": ud.group(2).lower().replace("60m", "1h") if ud else None,
                    "price_to_beat": ptb, "price_to_beat_source": "World (market terms)" if ptb else None,
                    "price_to_beat_time": m.get("openTime"),
                    "rules": _rules(m), "outcome_title": m.get("title"), "status": "live" if open_ else "closing",
                    "kickoff": _iso(e.get("strikeDate")) if cat == "sports" else None,
                },
            )
            markets.append(mk)
            rows.append((m, mk))
        if not rows or ud:
            continue
        tags = e.get("tags") or []
        is_game = cat == "sports" and "futures" not in tags and " vs " in (e.get("title") or "") and 2 <= len(rows) <= 3
        if is_game:
            games.append(_game(e, rows, league or "Other"))
        else:
            hub_events.append({**_event(e, rows, cat), "league": league})
    games.sort(key=lambda g: (g["status"] != "live", g["rank"], g["start_time"] or "9"))
    hub_events.sort(key=lambda ev: (not ev["traded"], not ev["multi"], -ev["volume"]))
    return markets, {"games": games, "events": hub_events, "source": "world_api", "at": int(now)}


def _rules(m: dict) -> str | None:
    rp = m.get("rulesPrimary")
    if isinstance(rp, dict):
        txt = rp.get("template") or ""
        for k, v in (rp.get("tokens") or {}).items():
            val = str(v.get("value", "")) if isinstance(v, dict) else str(v)      # tokens are {"type": ..., "value": ...}
            txt = txt.replace("{{" + k + "}}", val).replace("{" + k + "}", val)
        return txt or None
    return rp if isinstance(rp, str) else None


def _leg(mk: Market, short: str, name: str, start: str | None) -> dict:
    return {"short": short, "name": name, "leg_id": f"{mk.id}:YES", "side": "YES", "label": name, "price": mk.outcomes[0].price,
            "condition_id": "", "market_id": mk.id, "title": mk.question, "end_date": start, "image": mk.image}


def _game(e: dict, rows: list, league: str) -> dict:
    title = e.get("title") or ""
    home, away = [s.strip() for s in title.split(" vs ", 1)]
    by_name = {(m.get("title") or "").strip().lower(): mk for m, mk in rows}
    h, a, d = by_name.get(home.lower()), by_name.get(away.lower()), by_name.get("draw")
    if not (h and a):                                   # titles not matching: fall back to row order
        teams = [mk for m, mk in rows if (m.get("title") or "").lower() != "draw"]
        h, a = (teams + [None, None])[:2]
    start = _iso(e.get("strikeDate"))
    st = e.get("strikeDate") or 0
    live = bool(st) and st <= time.time() < st + 3 * 3600
    main = [_leg(h, "1", home, start)] + ([_leg(d, "X", "Draw", start)] if d else []) + [_leg(a, "2", away, start)] if h and a else []
    ms = [mk for _, mk in rows]
    return {
        "key": e.get("ticker"), "title": f"{home} vs {away}", "end_date": start, "start_time": start, "image": None,
        "market_count": len(ms), "volume": round(sum(mk.volume for mk in ms), 2), "league": league,
        "tags": [LEAGUE_SLUG.get(league) or SLUG.get(league, "sports"), "sports"] + (["soccer"] if league in SOCCER else []),
        "teams": [home, away], "friends": 0, "main": main,
        "logos": [{"name": home, "logo": h.image if h else None, "abbr": home[:3].upper(), "color": None},
                  {"name": away, "logo": a.image if a else None, "abbr": away[:3].upper(), "color": None}],
        "rank": PRIORITY.index(league) if league in PRIORITY else 99, "status": "live" if live else "upcoming",
        "score": None, "period": None, "elapsed": None, "game_id": None,
        "lines": [{"market_id": mk.id, "question": mk.question, "yes": mk.outcomes[0].price} for mk in ms],
    }


def _event(e: dict, rows: list, cat: str) -> dict:
    multi = len(rows) > 1
    outs = sorted(({"market_id": mk.id, "name": (_outcome_name(m) or mk.question), "question": mk.question, "outcomes": ["Yes", "No"],
                    "yes": mk.outcomes[0].price or 0.0, "no": mk.outcomes[1].price or 0.0, "volume": mk.volume,
                    "end_date": mk.end_date, "traded": mk.outcomes[0].price is not None} for m, mk in rows),
                  key=lambda o: (not o["traded"], -o["yes"], -o["volume"]))
    title = (e.get("title") or "") if multi else rows[0][1].question
    return {"id": outs[0]["market_id"], "title": title, "slug": e.get("ticker"), "image": e.get("imageUrl") or None,
            "end_date": rows[0][1].end_date, "volume": round(sum(o["volume"] for o in outs), 2), "volume_24h": 0,
            "tags": [cat] + list(e.get("tags") or []), "multi": multi, "outcomes": outs[:3], "more": max(0, len(outs) - 3),
            "all": outs[:60], "traded": any(o["traded"] for o in outs), "subtitle": e.get("subtitle")}


async def fetch_series(client: httpx.AsyncClient | None = None) -> list[dict]:
    own = client is None
    c = client or httpx.AsyncClient(timeout=30)
    try:
        r = await c.get(f"{API}/series", params={"limit": 500}, headers=headers())
        r.raise_for_status()
        return r.json().get("series") or []
    finally:
        if own:
            await c.aclose()


def leagues(series: list[dict], markets: list[Market], logos: dict[str, str]) -> list[dict]:
    """Every sports league World runs, with its logo and open market count (also leagues with nothing open today)."""
    open_by: dict[str, int] = {}
    for m in markets:
        lg = m.extra.get("league")
        if lg:
            open_by[lg] = open_by.get(lg, 0) + 1
    out: dict[str, dict] = {}
    for s in series:
        if (s.get("category") or "").lower() != "sports":
            continue
        name = _league(s.get("ticker") or "")
        if not name:
            continue
        cur = out.setdefault(name, {"name": name, "slug": LEAGUE_SLUG.get(name, name.lower()), "sport": SPORT_OF.get(name, "Sports"),
                                    "logo": logos.get(name) or s.get("imageUrl") or None, "open": open_by.get(name, 0),
                                    "rank": PRIORITY.index(name) if name in PRIORITY else 99, "series": []})
        cur["series"].append({"ticker": s.get("ticker"), "title": s.get("title")})
    return sorted(out.values(), key=lambda x: (x["rank"], -x["open"], x["name"]))
