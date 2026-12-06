"""Game schedule (start times, live state, scores, team logos) for the leagues World covers.

World publishes no game time, so the indexer pulls the public ESPN scoreboard feed per league per day
(SCHEDULE_SOURCE=espn) every 10 minutes and matches teams to World's markets by name.
"""
from __future__ import annotations

import asyncio
import logging
import re
import unicodedata
import time
from datetime import datetime, timedelta, timezone

import httpx

log = logging.getLogger("pally.schedule")

FEEDS = {
    "Premier League": "soccer/eng.1", "Champions League": "soccer/uefa.champions", "LaLiga": "soccer/esp.1",
    "Serie A": "soccer/ita.1", "Bundesliga": "soccer/ger.1", "Ligue 1": "soccer/fra.1", "MLS": "soccer/usa.1",
    "NFL": "football/nfl", "NBA": "basketball/nba", "NHL": "hockey/nhl", "MLB": "baseball/mlb",
    "College Basketball": "basketball/mens-college-basketball", "College Football": "football/college-football",
    "World Cup 2026": "soccer/fifa.world", "Nations League": "soccer/uefa.nations", "UFC": "mma/ufc", "Formula 1": "racing/f1",
    "ATP": "tennis/atp", "WTA": "tennis/wta", "Golf": "golf/pga",
}
GROUPS = {"College Basketball": "50", "College Football": "80"}
TEAM_SPORTS = {"Premier League", "Champions League", "LaLiga", "Serie A", "Bundesliga", "Ligue 1", "MLS", "NFL", "NBA", "NHL", "MLB",
               "College Basketball", "College Football", "World Cup 2026", "Nations League"}
# League priority (football first for NG/GH/KE, the default audience).
PRIORITY = ["Premier League", "Champions League", "LaLiga", "Serie A", "Bundesliga", "Ligue 1", "NFL", "NBA"]
SLUG = {"Premier League": "epl", "Champions League": "ucl", "LaLiga": "laliga", "Serie A": "serie-a", "Bundesliga": "bundesliga",
        "Ligue 1": "ligue-1", "MLS": "mls", "NFL": "nfl", "NBA": "nba", "NHL": "nhl", "MLB": "mlb",
        "College Basketball": "ncaab", "College Football": "cfb"}


def rank(league: str) -> int:
    return PRIORITY.index(league) if league in PRIORITY else 99


def _norm(s: str) -> str:
    """Lowercase, accents stripped ("Atlético" == "Atletico"), punctuation dropped."""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9 ]", "", s.lower().replace("&", "and")).strip()


def team_keys(t: dict) -> set[str]:
    keys = {t.get("displayName", ""), t.get("shortDisplayName", ""), t.get("location", ""), t.get("name", ""), t.get("abbreviation", "")}
    return {_norm(k) for k in keys if k}


def world_keys(name: str) -> set[str]:
    """'EDM Oilers' -> {'edm oilers', 'oilers', 'edm'}; 'Brighton & Hove Albion' -> {..., 'brighton'}."""
    n = _norm(name)
    out = {n}
    parts = n.split()
    if len(parts) >= 2 and re.fullmatch(r"[A-Z]{2,4}", name.split()[0] or ""):
        out |= {" ".join(parts[1:]), parts[0]}
    if parts:
        out.add(parts[0] if len(parts[0]) > 3 else n)
    return out


class Schedule:
    def __init__(self) -> None:
        self.games: list[dict] = []
        self.fetched = 0.0
        self.league_logos: dict[str, str] = {}

    async def refresh(self, days: int = 12) -> None:
        if time.monotonic() - self.fetched < 600 and self.games:
            return
        out: list[dict] = []
        today = datetime.now(timezone.utc).date()
        async with httpx.AsyncClient(timeout=12) as c:
            sem = asyncio.Semaphore(4)

            async def one(league: str, path: str, day) -> None:  # noqa: ANN001
                async with sem:
                    try:
                        params = {"dates": day.strftime("%Y%m%d"), "limit": 400}
                        if league in GROUPS:
                            params["groups"] = GROUPS[league]          # all Division I / FBS, not just featured games
                        r = await c.get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/scoreboard", params=params)
                        j = r.json() if r.status_code == 200 else {}
                        evs = j.get("events") or []
                        lg = (j.get("leagues") or [{}])[0]
                        logo = next((x.get("href") for x in lg.get("logos") or [] if "dark" not in (x.get("rel") or [])), None) or next((x.get("href") for x in lg.get("logos") or []), None)
                        if logo:
                            self.league_logos[league] = logo
                    except (httpx.HTTPError, ValueError):
                        return
                for e in evs:
                    comp = (e.get("competitions") or [{}])[0]
                    cs = comp.get("competitors") or []
                    if len(cs) != 2:
                        continue
                    home = next((x for x in cs if x.get("homeAway") == "home"), cs[0])
                    away = next((x for x in cs if x is not home), cs[1])
                    st = e.get("status", {}).get("type", {})
                    out.append({
                        "id": e.get("id"), "league": league, "start": e.get("date"),
                        "state": st.get("state"),                     # pre | in | post
                        "detail": st.get("shortDetail"), "period": e.get("status", {}).get("period"),
                        "clock": e.get("status", {}).get("displayClock"),
                        "teams": [{"t": home["team"], "score": home.get("score")}, {"t": away["team"], "score": away.get("score")}],
                    })
            # Team sports: the full window; individual sports (UFC, F1, tennis, golf): today only, for the league logo.
            await asyncio.gather(*(one(lg, p, today + timedelta(days=d)) for lg, p in FEEDS.items()
                                   for d in (range(-1, days) if lg in TEAM_SPORTS else range(0, 1))))
        seen, uniq = set(), []
        for g in sorted(out, key=lambda g: g["start"] or ""):
            if g["id"] not in seen:
                seen.add(g["id"])
                uniq.append(g)
        self.games = uniq
        self.fetched = time.monotonic()
        log.info("schedule: %d games", len(uniq))


schedule = Schedule()
