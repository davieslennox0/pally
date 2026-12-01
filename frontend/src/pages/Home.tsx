/** Sportsbook home (Fade layout): calls row, quick tiles, Up/Down teasers, league chips, league-grouped rows. */
import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTrade } from "../App";
import { Stories } from "../components/Calls";
import { FmtIcon, MarketRow, UpDownTeaser } from "../components/MarketCards";
import { IBall, IBolt, ICards, ILandmark, ISearch, ITrophy } from "../components/icons";
import { Banner, Chips, FooterNote, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { useLivePrices, usePoll } from "../lib/hooks";
import type { Market } from "../lib/types";

const ASSETS = ["BTC", "ETH", "SOL", "XRP", "HYPE"];

export function groupByLeague(ms: Market[]): [string, Market[]][] {
  const g = new Map<string, Market[]>();
  for (const m of ms) {
    const k = m.extra.league || (m.extra.category === "politics" ? "Politics" : m.extra.category === "sports" ? "More sports" : "World");
    g.set(k, [...(g.get(k) || []), m]);
  }
  return [...g.entries()].sort((a, b) => b[1].filter((m) => m.outcomes[0].price != null).length - a[1].filter((m) => m.outcomes[0].price != null).length || b[1].length - a[1].length);
}

export default function Home() {
  const now = useNow();
  const nav = useNavigate();
  const trade = useTrade();
  const live = useLivePrices();
  const [sp, setSp] = useSearchParams();
  const league = sp.get("l") || "all";
  const crypto = usePoll("ud", () => api.markets("crypto", 60).then((r) => r.markets), 15000);
  const sports = usePoll("sb", () => api.markets("sports", 120).then((r) => r.markets), 20000);
  const politics = usePoll("pol", () => api.markets("politics", 30).then((r) => r.markets), 60000);
  const feed = usePoll("feed", () => api.feed(), 20000);
  const pick = (m: Market, side: "YES" | "NO") => trade({ market: m, side });

  const teasers = useMemo(() => {
    const out: Market[] = [];
    const xs = (crypto.data ?? []).filter((m) => m.extra.updown_asset && m.end_date && new Date(m.end_date).getTime() > now)
      .sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1));
    for (const a of ASSETS) { const m = xs.find((x) => x.extra.updown_asset === a); if (m) out.push(m); }
    return out;
  }, [crypto.data, now]);

  const groups = useMemo(() => groupByLeague(sports.data ?? []), [sports.data]);
  const leagues = [{ id: "all", label: "All" }, ...groups.slice(0, 10).map(([l]) => ({ id: l, label: l }))];
  const shown = league === "all" ? groups.slice(0, 6) : groups.filter(([l]) => l === league);

  return (
    <div className="page2">
      <Stories calls={feed.data?.stories ?? []} onOpen={(c) => nav(`/c/${c.id}`)} />
      <Link to="/markets" className="search" aria-label="Search markets"><ISearch size={18} /><span>Search teams, players, markets</span></Link>
      <div className="tiles">
        <Link to="/updown" className="tile"><IBolt />Up/Down</Link>
        <Link to="/markets?c=sports" className="tile"><IBall />Sports</Link>
        <Link to="/markets?c=politics" className="tile"><ILandmark />Politics</Link>
        <Link to="/calls" className="tile"><ICards />Calls</Link>
        <Link to="/leaders" className="tile"><ITrophy />Leaders</Link>
      </div>

      <SectionHeader title="Up or Down" live right={<Link to="/updown" className="sec-a">Open</Link>} />
      {!crypto.data ? <div className="ud-teasers"><Skel h={76} /><Skel h={76} /><Skel h={76} /></div>
        : !teasers.length ? <div className="empty2">No windows open right now.</div>
          : <div className="ud-teasers">{teasers.map((m) => <UpDownTeaser key={m.id} m={m} live={live[m.extra.updown_asset!]} now={now} />)}</div>}

      <SectionHeader title="Sports" right={<FmtIcon />} />
      <Chips label="Leagues" items={leagues} value={league} onChange={(l) => setSp(l === "all" ? {} : { l }, { replace: true })} />
      {sports.err && !sports.data ? <Banner onRetry={sports.reload}>Couldn't load markets.</Banner>
        : !sports.data ? <div className="list" style={{ marginTop: 12 }}><Skel h={68} /><Skel h={68} /><Skel h={68} /></div>
          : !shown.length ? <div className="empty2">Nothing open here right now.</div>
            : shown.map(([lg, ms]) => (
              <div key={lg}>
                <div className="league-h">{lg}</div>
                <div className="list">{ms.slice(0, league === "all" ? 6 : 60).map((m) => <MarketRow key={m.id} m={m} now={now} onPick={pick} hideLeague />)}</div>
                {league === "all" && ms.length > 6 && <button className="sec-a" onClick={() => setSp({ l: lg })}>All {lg} ({ms.length})</button>}
              </div>
            ))}

      {!!politics.data?.length && (
        <>
          <SectionHeader title="Politics & world" right={<Link to="/markets?c=politics" className="sec-a">All</Link>} />
          <div className="list">{politics.data.slice(0, 6).map((m) => <MarketRow key={m.id} m={m} now={now} onPick={pick} />)}</div>
        </>
      )}
      <FooterNote />
    </div>
  );
}
