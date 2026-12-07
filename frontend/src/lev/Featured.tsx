/** Featured carousel on /app: football → NBA → politics → other leagues. Slides every 5s; pauses while you swipe. */
import { useEffect, useMemo, useRef, useState } from "react";
import { FeaturedCard, leagueOf, PolCard } from "../rd/cards";
import { hub, useCached, useNow, type HubEvent, type HubGame } from "../rd/lib";

type Item = { kind: "game"; g: HubGame } | { kind: "pol"; e: HubEvent };
const SOCCER = ["Premier League", "Champions League", "LaLiga", "Serie A", "Bundesliga", "Ligue 1"];

export function Featured() {
  const now = useNow(30000);
  const games = useCached("games:featured", () => hub.games(120).then((r) => r.games));
  const pol = useCached("events:politics", () => hub.events("politics", "volume24hr", 12).then((r) => r.events));

  const items = useMemo<Item[]>(() => {
    const open = (games.data || []).filter((g) => g.main.length && g.status !== "live" && (!g.end_date || new Date(g.end_date).getTime() > now));
    const best = (xs: HubGame[]) => xs.slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.volume - a.volume)[0];
    const out: Item[] = [];
    const used = new Set<string>();
    const add = (g?: HubGame) => { if (g && !used.has(g.key)) { used.add(g.key); out.push({ kind: "game", g }); } };
    add(best(open.filter((g) => SOCCER.includes(leagueOf(g)))));                    // football
    add(best(open.filter((g) => leagueOf(g) === "NBA")));                            // NBA
    const topPol = (pol.data || []).slice().sort((a, b) => b.volume - a.volume)[0];  // politics
    if (topPol) out.push({ kind: "pol", e: topPol });
    const byLeague = new Map<string, HubGame>();                                       // others: the best game of each other league
    for (const g of open) {
      const l = leagueOf(g);
      if (SOCCER.includes(l) || l === "NBA" || used.has(g.key)) continue;
      const cur = byLeague.get(l);
      if (!cur || (g.rank ?? 99) < (cur.rank ?? 99) || ((g.rank ?? 99) === (cur.rank ?? 99) && g.volume > cur.volume)) byLeague.set(l, g);
    }
    [...byLeague.values()].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.volume - a.volume).slice(0, 3).forEach(add);
    return out;
  }, [games.data, pol.data, now]);

  const wrap = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const pausedUntil = useRef(0);
  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => {
      const el = wrap.current;
      if (!el || Date.now() < pausedUntil.current || document.visibilityState !== "visible") return;
      const kids = el.children as HTMLCollectionOf<HTMLElement>;
      const step = kids.length > 1 ? kids[1].offsetLeft - kids[0].offsetLeft : el.clientWidth;
      const next = (Math.round(el.scrollLeft / Math.max(1, step)) + 1) % items.length;
      el.scrollTo({ left: kids[next].offsetLeft - kids[0].offsetLeft, behavior: "smooth" });
    }, 5000);
    return () => clearInterval(t);
  }, [items.length]);

  if (!games.data && !pol.data) return <div className="feat-slot"><div className="feat" aria-hidden /></div>;
  if (!items.length) return null;
  return (
    <section aria-label="Featured" className="mh-feat" style={{ marginTop: 14 }}>
      <div className="feat-wrap" ref={wrap} onPointerDown={() => { pausedUntil.current = Date.now() + 10000; }}
        onScroll={(e) => { const el = e.currentTarget; const k = el.children as HTMLCollectionOf<HTMLElement>;
          const step = k.length > 1 ? k[1].offsetLeft - k[0].offsetLeft : el.clientWidth; setI(Math.round(el.scrollLeft / Math.max(1, step))); }}>
        {items.map((it) => it.kind === "game" ? <FeaturedCard key={it.g.key} g={it.g} now={now} />
          : <div key={it.e.id} className="feat feat-pol"><PolCard ev={it.e} now={now} /></div>)}
      </div>
      {items.length > 1 && <div className="dots" aria-hidden>{items.map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>}
    </section>
  );
}
