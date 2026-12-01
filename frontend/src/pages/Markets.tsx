/** Markets: search, category chips, sort chips, Sports (games by league), Politics & world (event cards), singles. */
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTrade } from "../App";
import { EventCard, MatchRow } from "../components/Hub";
import { FmtIcon, PolCard } from "../components/MarketCards";
import { ISearch } from "../components/icons";
import { Banner, Chips, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { useHub, usePoll } from "../lib/hooks";
import type { HubEvent, HubGame, Market } from "../lib/types";
import { byLeague, RowsSkeleton } from "./Home";

type Cat = "all" | "sports" | "politics" | "economy" | "culture" | "crypto";
type Sort = "trending" | "volume" | "az";
const CATS: { id: Cat; label: string }[] = [
  { id: "all", label: "All" }, { id: "sports", label: "Sports" }, { id: "politics", label: "Politics" },
  { id: "economy", label: "Economy" }, { id: "culture", label: "Culture" }, { id: "crypto", label: "Crypto" },
];
const SORTS: { id: Sort; label: string }[] = [{ id: "trending", label: "Trending" }, { id: "volume", label: "Volume" }, { id: "az", label: "A–Z" }];

export default function Markets() {
  const [sp, setSp] = useSearchParams();
  const cat = (CATS.find((c) => c.id === sp.get("c"))?.id ?? "all") as Cat;
  const showAll = sp.get("all") === "1";
  const [sort, setSort] = useState<Sort>("trending");
  const [q, setQ] = useState("");
  const now = useNow();
  const trade = useTrade();
  const hub = useHub();
  const singlesCat = cat === "all" || cat === "sports" ? "politics" : cat;
  const singles = usePoll(`singles:${singlesCat}:${showAll}`, () => api.markets(singlesCat, 40, showAll).then((r) => r.markets), 30000);
  const ql = q.trim().toLowerCase();

  const games = useMemo(() => {
    let xs = (hub.data?.games ?? []).filter((g) => showAll || g.traded || g.market_count > 2);
    if (ql) xs = xs.filter((g) => `${g.key} ${g.league}`.toLowerCase().includes(ql));
    return sortGames(xs, sort);
  }, [hub.data, ql, sort, showAll]);
  const events = useMemo(() => {
    let xs = (hub.data?.events ?? []).filter((e) => (cat === "all" ? true : cat === "sports" ? e.category === "sports" : e.category === cat));
    if (!showAll) xs = xs.filter((e) => e.traded || e.all.length > 3);
    if (ql) xs = xs.filter((e) => `${e.title} ${e.all.map((o) => o.name).join(" ")}`.toLowerCase().includes(ql));
    return sortEvents(xs, sort);
  }, [hub.data, cat, ql, sort, showAll]);
  const inEvents = new Set((hub.data?.events ?? []).flatMap((e) => e.all.map((o) => o.market_id)));
  const loose = (singles.data ?? []).filter((m) => !inEvents.has(m.id) && (!ql || m.question.toLowerCase().includes(ql)));
  const showSports = cat === "all" || cat === "sports";
  const showWorld = cat !== "sports" && cat !== "crypto";

  return (
    <div className="page2">
      <label className="search">
        <ISearch size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search markets, teams, people" aria-label="Search markets" />
      </label>
      <Chips label="Categories" items={CATS} value={cat} onChange={(c) => setSp(c === "all" ? {} : { c, ...(showAll ? { all: "1" } : {}) }, { replace: true })} />
      <Chips label="Sort" items={SORTS} value={sort} onChange={setSort} />
      <label className="row t2" style={{ gap: 8, fontSize: 13, fontWeight: 600, marginTop: 10 }}>
        <input type="checkbox" checked={showAll} onChange={(e) => setSp({ ...(cat !== "all" ? { c: cat } : {}), ...(e.target.checked ? { all: "1" } : {}) }, { replace: true })} />
        Show all, including markets with no trades yet
      </label>

      {cat === "crypto" && <div className="empty2">Crypto lives on the 5-minute page. <Link to="/updown" className="link2">Open Up or Down</Link></div>}

      {showSports && (
        <section aria-label="Sports">
          <SectionHeader title="Sports" right={<FmtIcon />} />
          {hub.err && !hub.data ? <Banner onRetry={hub.reload}>Couldn't load markets.</Banner>
            : !hub.data ? <RowsSkeleton n={5} />
              : !games.length ? <div className="empty2">No games match.</div>
                : byLeague(games).map(([lg, gs]) => (
                  <div key={lg}><div className="league-h">{lg}</div>
                    <div className="list">{gs.slice(0, 30).map((g) => <MatchRow key={g.key} g={g} hideLeague />)}</div></div>
                ))}
          {cat === "sports" && events.length > 0 && (
            <>
              <SectionHeader title="Futures" />
              <div className="pcards">{events.map((e) => <EventCard key={e.id} e={e} />)}</div>
            </>
          )}
        </section>
      )}

      {showWorld && (
        <section aria-label="Politics and world">
          <SectionHeader title={cat === "all" ? "Politics & world" : CATS.find((c) => c.id === cat)!.label} />
          {!hub.data ? <div className="pcards"><Skel h={150} r={16} /><Skel h={150} r={16} /></div>
            : !events.filter((e) => cat !== "all" || e.category !== "sports").length && !loose.length ? <div className="empty2">Nothing open here right now.</div>
              : <div className="pcards">
                {events.filter((e) => cat !== "all" || e.category !== "sports").map((e) => <EventCard key={e.id} e={e} />)}
                {loose.map((m: Market) => <PolCard key={m.id} m={m} now={now} onPick={(mm, s) => trade({ market: mm, side: s })} />)}
              </div>}
        </section>
      )}
    </div>
  );
}

function sortGames(xs: HubGame[], s: Sort) {
  const c = [...xs];
  if (s === "volume") return c.sort((a, b) => b.volume - a.volume);
  if (s === "az") return c.sort((a, b) => a.key.localeCompare(b.key));
  return c.sort((a, b) => Number(b.traded) - Number(a.traded) || b.volume - a.volume || b.market_count - a.market_count);
}
function sortEvents(xs: HubEvent[], s: Sort) {
  const c = [...xs];
  if (s === "volume") return c.sort((a, b) => b.volume - a.volume);
  if (s === "az") return c.sort((a, b) => a.title.localeCompare(b.title));
  return c.sort((a, b) => Number(b.traded) - Number(a.traded) || b.volume - a.volume || b.all.length - a.all.length);
}
