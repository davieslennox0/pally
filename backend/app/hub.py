"""Fade-style hub from World's single-question markets:
- games:  "Will EDM Oilers win?" + "Will CGY Flames win?", paired by the totals line "… EDM Oilers vs CGY Flames"
- events: "Will <name> win|be <event>?" grouped into one ranked card ("2028 US Presidential Election")
Built by the indexer, stored as JSON in kv["hub"], served by /api/hub.
"""
from __future__ import annotations

import re
from collections import defaultdict

from .adapters.base import Market

_ML = re.compile(r"^Will (?:the )?(.+?) win\?$", re.I)
_PAIR = re.compile(r"scored in (.+?) (?:vs\.?|@|at|v) (.+?)\?$", re.I)
_EVENT = re.compile(r"^Will (?:the )?(.+?) (win|be|become|have|finish|make|reach) (the )?(.+?)\??$", re.I)
_TOTAL = re.compile(r"more than ([\d.]+) total (goals|points|runs)", re.I)
_SPREAD = re.compile(r"^Will (?:the )?(.+?) win by more than ([\d.]+) (goals|points|runs)\?$", re.I)


def _p(m: Market) -> float | None:
    p = m.outcomes[0].price
    return p if p is not None and 0 < p < 1 else None


def _best(ms: list[Market]) -> Market:
    return sorted(ms, key=lambda m: (_p(m) is None, -(m.extra.get("last_traded_at") or 0), -(m.volume or 0)))[0]


def _leg(m: Market) -> dict:
    return {"market_id": m.id, "yes": _p(m), "no": (1 - _p(m)) if _p(m) is not None else None, "image": m.image}


def build(markets: list[Market]) -> dict:
    sports = [m for m in markets if m.extra.get("category") == "sports" and m.accepting_orders]
    ml: dict[str, list[Market]] = defaultdict(list)
    for m in sports:
        mt = _ML.match(m.question.strip())
        if mt:
            ml[mt.group(1).strip()].append(m)

    games: dict[tuple, dict] = {}
    for m in sports:
        mt = _PAIR.search(m.question.strip())
        if not mt:
            continue
        a, b = mt.group(1).strip(), mt.group(2).strip()
        key = tuple(sorted((a, b)))
        g = games.get(key)
        if g is None:
            if a not in ml or b not in ml:
                continue                     # need both moneylines to price the game
            ma, mb = _best(ml[a]), _best(ml[b])
            g = games[key] = {"key": f"{a} vs {b}", "league": ma.extra.get("league") or mb.extra.get("league") or "Other",
                              "teams": [a, b], "logos": [ma.image, mb.image],
                              "main": [{"name": a, **_leg(ma)}, {"name": b, **_leg(mb)}],
                              "lines": [], "volume": round((ma.volume or 0) + (mb.volume or 0), 2),
                              "traded": _p(ma) is not None or _p(mb) is not None}
        tm = _TOTAL.search(m.question)
        if tm:
            g["lines"].append({"kind": "total", "line": float(tm.group(1)), "unit": tm.group(2), **_leg(m)})
    for g in games.values():
        for team in g["teams"]:
            for m in sports:
                sp = _SPREAD.match(m.question.strip())
                if sp and sp.group(1).strip() == team:
                    g["lines"].append({"kind": "spread", "team": team, "line": float(sp.group(2)), "unit": sp.group(3), **_leg(m)})
        g["lines"].sort(key=lambda x: (x["kind"], x.get("team", ""), x["line"]))
        # one market per line value (World repeats lines per game night)
        seen, uniq = set(), []
        for ln in g["lines"]:
            k = (ln["kind"], ln.get("team"), ln["line"])
            if k not in seen:
                seen.add(k)
                uniq.append(ln)
        g["lines"] = uniq[:12]
        g["market_count"] = 2 + len(g["lines"])

    in_game = {leg["market_id"] for g in games.values() for leg in g["main"]}
    groups: dict[str, list[tuple[str, Market]]] = defaultdict(list)
    for m in markets:
        if not m.accepting_orders or m.extra.get("updown_asset") or m.id in in_game:
            continue
        q = m.question.strip()
        if _ML.match(q) or _SPREAD.match(q) or _TOTAL.search(q):
            continue
        mt = _EVENT.match(q)
        if mt:
            title = mt.group(4).strip().rstrip("?")
            title = title[0].upper() + title[1:]
            groups[(m.extra.get("category") or "other") + "|" + title].append((mt.group(1).strip(), m))
    events = []
    for k, members in groups.items():
        cat, title = k.split("|", 1)
        by_name: dict[str, Market] = {}
        for name, m in members:
            if name not in by_name or _best([by_name[name], m]) is m:
                by_name[name] = m
        if len(by_name) < 2:
            continue
        outs = sorted(({"name": n, **_leg(m), "volume": m.volume or 0} for n, m in by_name.items()),
                      key=lambda o: (o["yes"] is None, -(o["yes"] or 0), -o["volume"]))
        events.append({"id": outs[0]["market_id"], "title": title, "category": cat,
                       "league": next((m.extra.get("league") for _, m in members if m.extra.get("league")), None),
                       "multi": True, "outcomes": outs[:3], "more": max(0, len(outs) - 3), "all": outs,
                       "volume": round(sum(o["volume"] for o in outs), 2), "traded": any(o["yes"] is not None for o in outs)})
    events.sort(key=lambda e: (not e["traded"], -e["volume"], -len(e["all"])))
    gl = sorted(games.values(), key=lambda g: (not g["traded"], -g["volume"]))
    return {"games": gl, "events": events}
