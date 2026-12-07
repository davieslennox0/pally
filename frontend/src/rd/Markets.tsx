/** Markets tab: search, category chips, sort, the right row component per category. */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "./session";
import type { Market } from "../lib/types";
import { leagueOf, LiveRow, MatchRow, PolCard } from "./cards";
import { useLiveScores } from "./live";
import { RowsSkeleton } from "./Home";
import { ISearch } from "./icons";
import { hub, useCached, useNow, type HubEvent } from "./lib";
import { Banner, Chips, FmtToggle, FooterNote, LeagueHead, PriceButton, SectionHeader, Skel } from "./ui";

type Cat = "all" | "updown" | "football" | "live" | "politics" | "crypto" | "economy" | "weather" | "culture";
type Sort = "volume24hr" | "endDate" | "startDate" | "volume";
const CATS: { id: Cat; label: string }[] = [
  { id: "all", label: "All" }, { id: "updown", label: "Crypto Up/Down 1h" }, { id: "football", label: "Football" }, { id: "live", label: "Live" }, { id: "politics", label: "Politics" },
  { id: "crypto", label: "Crypto" }, { id: "economy", label: "Economy" }, { id: "weather", label: "Weather" }, { id: "culture", label: "Culture" },
];
const SORTS: { id: Sort; label: string }[] = [{ id: "volume24hr", label: "Trending" }, { id: "endDate", label: "Ending soon" }, { id: "startDate", label: "New" }, { id: "volume", label: "Volume" }];
const EVENT_TAG: Partial<Record<Cat, string>> = { politics: "politics", crypto: "crypto", economy: "economy", weather: "weather", culture: "pop-culture" };

export default function RdMarkets() {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const now = useNow();
  const { authenticated } = useSession();
  const cat = (CATS.find((c) => c.id === sp.get("c"))?.id ?? "all") as Cat;
  const [sort, setSort] = useState<Sort>("volume24hr");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Market[] | null>(null);
  const scores = useLiveScores();
  const games = useCached(`games:${authenticated}`, () => hub.games(120).then((r) => r.games));
  const tag = EVENT_TAG[cat] ?? (cat === "all" ? "politics" : null);
  const lg = sp.get("l") || "";
  const lgs = useCached("leagues", () => hub.leagues());
  const logoOf = (name: string) => lgs.data?.find((x) => x.name === name)?.logo ?? null;
  const lgEvents = useCached(lg ? `lgev:${lg}` : "noop3", () => (lg ? hub.leagueEvents(lg) : Promise.resolve([] as HubEvent[])));
  const evs = useCached(tag ? `events:${tag}:${sort}` : "noop2", () => (tag ? hub.events(tag, sort === "endDate" ? "endDate" : "volume24hr", 30).then((r) => r.events) : Promise.resolve([] as HubEvent[])));

  useEffect(() => {
    if (q.trim().length < 2) { setResults(null); return; }
    const t = setTimeout(() => api.search(q.trim(), 20)
      .then((r) => setResults(r.markets.filter((m) => !m.outcomes.some((o) => o.price != null && (o.price >= 0.97 || o.price <= 0.03)))))
      .catch(() => setResults([])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const gameList = useMemo(() => {
    let xs = games.data || [];
    if (lg) return xs.filter((g) => leagueOf(g) === lg);
    if (cat === "football") xs = xs.filter((g) => g.tags.includes("soccer"));
    xs = cat === "live" ? xs.filter((g) => g.status === "live") : xs.filter((g) => g.status !== "live");   // started games live in LIVE
    if (sort === "volume" || sort === "volume24hr") xs = [...xs].sort((a, b) => b.volume - a.volume);
    return xs;
  }, [games.data, cat, sort, now, lg]);
  const showGames = !!lg || ["all", "football", "live"].includes(cat);
  const showEvents = !lg && !!tag;
  const leagueChips = [{ id: "", label: "All leagues" }, ...(lgs.data ?? []).filter((x) => x.open > 0).map((x) => ({ id: x.name, label: x.name, icon: x.logo }))];

  return (
    <div className="page2">
      <label className="row" style={{ gap: 8, marginTop: 12, background: "var(--surface-2)", borderRadius: 12, padding: "0 12px", height: 46 }}>
        <ISearch size={18} style={{ color: "var(--text-3)" }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search World markets, teams, people" aria-label="Search markets"
          style={{ flex: 1, background: "transparent", border: 0, outline: "none", color: "var(--text)", fontSize: 15, height: 44 }} />
      </label>
      {results ? (
        <section aria-label="Search results">
          <SectionHeader title={`Results for “${q.trim()}”`} right={<FmtToggle />} />
          {!results.length ? <div className="empty2">No markets match.</div> : (
            <div className="pcards">{results.map((m) => (
              <article key={m.id} className="pcard">
                <Link to={`/m/${m.id}`} className="pcard-q">{m.question}</Link>
                <div className="pbar" aria-hidden><i style={{ width: `${Math.round((m.outcomes[0]?.price ?? 0) * 100)}%` }} /></div>
                <div className="pgrid n2">
                  {m.outcomes.slice(0, 2).map((o) => (
                    <PriceButton key={o.side} size="row" label={o.label}
                      leg={o.price == null ? null : { gameKey: `m:${m.id}`, marketId: m.id, outcomeId: o.side, label: o.label, price: o.price, game: m.event_title || m.question, title: m.question, endDate: m.end_date, image: m.image }} />
                  ))}
                </div>
              </article>
            ))}</div>
          )}
        </section>
      ) : (
        <>
          <Chips label="Categories" items={CATS} value={cat} onChange={(c) => (c === "updown" ? navigate("/updown?w=1h") : setSp(c === "all" ? {} : { c }, { replace: true }))} />
          <Chips label="Leagues" items={leagueChips} value={lg} onChange={(v) => setSp(v ? { l: v } : (cat === "all" ? {} : { c: cat }), { replace: true })} />
          {lg && <div className="row between" style={{ marginTop: 14 }}><h1 className="h1 row" style={{ margin: 0, gap: 10 }}>{logoOf(lg) && <img src={logoOf(lg)!} alt="" width={28} height={28} style={{ objectFit: "contain" }} />}{lg}</h1><Link to="/leagues" className="sec-a">All leagues</Link></div>}
          {lg && (lgEvents.data ?? []).some((e) => e.tags.includes("futures")) && (
            <section aria-label="Futures">
              <SectionHeader title="Futures" />
              <div className="pcards">{lgEvents.data!.filter((e) => e.tags.includes("futures")).map((e) => <PolCard key={e.id} ev={e} now={now} />)}</div>
            </section>
          )}
          <Chips label="Sort" items={SORTS} value={sort} onChange={setSort} />
          {showGames && (
            <section aria-label="Games">
              <SectionHeader title={cat === "live" ? "Live" : cat === "football" ? "Football" : "Sports"} right={<FmtToggle />} />
              {games.err && !games.data ? <Banner onRetry={games.reload}>Couldn't load prices</Banner>
                : !games.data ? <RowsSkeleton n={5} /> : !gameList.length ? <div className="empty2">No games here right now.</div>
                  : groupByLeague(gameList.slice(0, lg ? 120 : 60)).map(([lg, gs]) => (
                    <div key={lg}><LeagueHead name={lg} logo={logoOf(lg)} /><div className="list">{gs.map((g) => (cat === "live" || g.status === "live"
                      ? <LiveRow key={g.key} g={g} live={g.game_id ? scores.get(g.game_id) : undefined} /> : <MatchRow key={g.key} g={g} now={now} hideLeague />))}</div></div>
                  ))}
            </section>
          )}
          {lg && (lgEvents.data ?? []).some((e) => !e.tags.includes("futures")) && (
            <section aria-label="More markets">
              <SectionHeader title="More markets" />
              <div className="pcards">{lgEvents.data!.filter((e) => !e.tags.includes("futures")).slice(0, 30).map((e) => <PolCard key={e.id} ev={e} now={now} />)}</div>
            </section>
          )}
          {showEvents && (
            <section aria-label="Markets">
              <SectionHeader title={cat === "all" ? "Politics & world" : CATS.find((c) => c.id === cat)!.label} right={!showGames ? <FmtToggle /> : undefined} />
              {!evs.data ? <div className="pcards"><Skel h={150} r={16} /><Skel h={150} r={16} /></div>
                : !evs.data.length ? <div className="empty2">Nothing open here right now.</div>
                  : <div className="pcards">{evs.data.slice(0, cat === "all" ? 6 : 30).map((e) => <PolCard key={e.id} ev={e} now={now} />)}</div>}
            </section>
          )}
        </>
      )}
      <FooterNote />
    </div>
  );
}

function groupByLeague<T extends Parameters<typeof leagueOf>[0]>(gs: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const g of gs) { const k = leagueOf(g); m.set(k, [...(m.get(k) || []), g]); }
  return [...m.entries()];
}
