"""Sportsbook hub over World markets.

games:  scheduled fixtures (start time, live state, score, logos) matched to World's per-team win markets.
        World runs one "Will <team> win?" market per game night and publishes no date, so a team's open
        win markets are assigned to its upcoming games in creation order (oldest market -> soonest game).
events: World questions grouped into one ranked card ("Will <name> win the 2028 …?"), plus single
        yes/no markets, in the HubEvent shape.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timezone

from .adapters.base import Market
from .schedule import SLUG, rank, team_keys, world_keys

_ML = re.compile(r"^Will (?:the )?(.+?) win\?$", re.I)
_EVENT = re.compile(r"^Will (?:the )?(.+?) (win|be|become|have|finish|make|reach) (the )?(.+?)\??$", re.I)
_LINE = re.compile(r"win by more than|total (goals|points|runs)", re.I)


def _p(m: Market) -> float | None:
    p = m.outcomes[0].price
    return p if p is not None and 0 < p < 1 else None


def _main(short: str, name: str, m: Market, title: str, start: str | None, logo: str | None) -> dict:
    return {"short": short, "name": name, "leg_id": f"{m.id}:YES", "side": "YES", "label": name, "price": _p(m),
            "condition_id": "", "market_id": m.id, "title": title, "end_date": start, "image": logo or m.image}


def build_games(markets: list[Market], fixtures: list[dict], created: dict[str, int]) -> list[dict]:
    ml: dict[str, list[Market]] = defaultdict(list)        # world team name -> its open win markets
    league_of: dict[str, str | None] = {}
    for m in markets:
        if m.extra.get("category") != "sports" or not m.accepting_orders:
            continue
        mt = _ML.match(m.question.strip())
        if mt:
            name = mt.group(1).strip()
            ml[name].append(m)
            league_of.setdefault(name, m.extra.get("league"))
    keys = {n: world_keys(n) for n in ml}

    def find(team: dict, league: str) -> str | None:
        tk = team_keys(team)
        best = None
        for n, wk in keys.items():
            lg = league_of.get(n)
            if lg not in (league, None, "Other") and not (league.startswith("College") and lg and lg.startswith("College")):
                continue
            hit = wk & tk
            if hit and (best is None or len(max(hit, key=len)) > best[1]):
                best = (n, len(max(hit, key=len)))
        return best[0] if best else None

    now = datetime.now(timezone.utc).isoformat()
    upcoming = [f for f in fixtures if f["state"] in ("pre", "in") and (f["state"] == "in" or (f["start"] or "") >= now[:16])]
    by_team: dict[str, list[tuple[dict, int]]] = defaultdict(list)
    matched = []
    for f in upcoming:
        names = [find(t["t"], f["league"]) for t in f["teams"]]
        if not all(names) or names[0] == names[1]:
            continue
        matched.append((f, names))
        for i, n in enumerate(names):
            by_team[n].append((f, i))
    # creation-order assignment of win markets to fixtures
    pick: dict[tuple[str, str], Market] = {}
    for n, fx in by_team.items():
        fx.sort(key=lambda x: x[0]["start"] or "")
        # Actively traded markets belong to the nearest game; the rest follow creation order.
        mk = sorted(ml[n], key=lambda m: (_p(m) is None, -(m.extra.get("last_traded_at") or 0) if _p(m) is not None else created.get(m.id, 1 << 62)))
        for (f, _), m in zip(fx, mk):
            pick[(f["id"], n)] = m

    games = []
    for f, names in matched:
        ms = [pick.get((f["id"], n)) for n in names]
        if not all(ms):
            continue
        teams = [t["t"] for t in f["teams"]]
        disp = [teams[i].get("shortDisplayName") or names[i] for i in range(2)] if f["league"] in ("NFL", "NBA", "NHL", "MLB") else [teams[i].get("displayName") or names[i] for i in range(2)]
        logos = [{"name": disp[i], "logo": teams[i].get("logo") or ms[i].image, "abbr": teams[i].get("abbreviation") or disp[i][:3].upper(),
                  "color": ("#" + teams[i]["color"]) if teams[i].get("color") else None} for i in range(2)]
        title = f"{disp[0]} vs {disp[1]}"
        lines = [m for m in markets if m.accepting_orders and _LINE.search(m.question) and all(x.lower() in m.question.lower() for x in names)]
        score = f"{f['teams'][0]['score']}-{f['teams'][1]['score']}" if f["state"] == "in" else None
        games.append({
            "key": f"{f['league']}:{f['id']}", "title": title, "end_date": f["start"], "start_time": f["start"],
            "image": None, "market_count": 2 + len(lines), "volume": round(sum((m.volume or 0) for m in ms), 2),
            "tags": [SLUG.get(f["league"], "sports"), "sports"] + (["soccer"] if f["league"] in ("Premier League", "Champions League", "LaLiga", "Serie A", "Bundesliga", "Ligue 1", "MLS") else []), "league": f["league"], "teams": disp, "friends": 0,
            "main": [_main("1", disp[0], ms[0], ms[0].question, f["start"], logos[0]["logo"]),
                     _main("2", disp[1], ms[1], ms[1].question, f["start"], logos[1]["logo"])],
            "logos": logos, "rank": rank(f["league"]), "status": "live" if f["state"] == "in" else "upcoming",
            "score": score, "period": f.get("detail"), "elapsed": f.get("clock"), "game_id": None,
            "lines": [{"market_id": m.id, "question": m.question, "yes": _p(m)} for m in lines[:16]],
        })
    games.sort(key=lambda g: (g["status"] != "live", g["rank"], g["start_time"] or ""))
    return games


def build_events(markets: list[Market], in_games: set[str]) -> list[dict]:
    groups: dict[str, list[tuple[str, Market]]] = defaultdict(list)
    singles: list[Market] = []
    for m in markets:
        if not m.accepting_orders or m.extra.get("updown_asset") or m.id in in_games:
            continue
        q = m.question.strip()
        if _ML.match(q) or _LINE.search(q):
            continue
        mt = _EVENT.match(q)
        if mt:
            title = mt.group(4).strip().rstrip("?")
            groups[(m.extra.get("category") or "economy") + "|" + title[:1].upper() + title[1:]].append((mt.group(1).strip(), m))
        else:
            singles.append(m)
    events = []
    for k, members in groups.items():
        cat, title = k.split("|", 1)
        if len(members) < 2:
            singles.extend(m for _, m in members)
            continue
        best: dict[str, Market] = {}
        for name, m in members:
            if name not in best or (_p(m) is not None and _p(best[name]) is None):
                best[name] = m
        outs = sorted(({"market_id": m.id, "name": n, "question": m.question, "outcomes": ["Yes", "No"],
                        "yes": _p(m) or 0.0, "no": (1 - _p(m)) if _p(m) is not None else 0.0, "volume": m.volume or 0,
                        "end_date": m.end_date, "traded": _p(m) is not None} for n, m in best.items()),
                      key=lambda o: (not o["traded"], -o["yes"], -o["volume"]))
        events.append({"id": outs[0]["market_id"], "title": title, "slug": None, "image": None, "end_date": None,
                       "volume": round(sum(o["volume"] for o in outs), 2), "volume_24h": 0, "tags": [cat], "multi": True,
                       "outcomes": outs[:3], "more": max(0, len(outs) - 3), "all": outs[:60], "traded": any(o["traded"] for o in outs)})
    for m in singles:
        p = _p(m)
        events.append({"id": m.id, "title": m.question, "slug": None, "image": m.image, "end_date": m.end_date,
                       "volume": m.volume or 0, "volume_24h": 0, "tags": [m.extra.get("category") or "economy"], "multi": False,
                       "outcomes": [{"market_id": m.id, "name": m.question, "question": m.question, "outcomes": ["Yes", "No"],
                                     "yes": p or 0.0, "no": (1 - p) if p is not None else 0.0, "volume": m.volume or 0,
                                     "end_date": m.end_date, "traded": p is not None}],
                       "more": 0, "all": [], "traded": p is not None})
    events.sort(key=lambda e: (not e["traded"], not e["multi"], -e["volume"]))
    return events


def build(markets: list[Market], fixtures: list[dict], created: dict[str, int]) -> dict:
    games = build_games(markets, fixtures, created)
    in_games = {o["market_id"] for g in games for o in g["main"]}
    return {"games": games, "events": build_events(markets, in_games)}
