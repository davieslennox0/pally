/** Home: calls row → quick tiles → chips → Featured → Politics & world → Upcoming (games by league). */
import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTrade } from "../App";
import { EventCard, FeaturedGame, MatchRow } from "../components/Hub";
import { FmtIcon, PolCard, UpDownCard } from "../components/MarketCards";
import { IBall, IBolt, IClock, ILandmark, IPlus, ISwords, IUsers } from "../components/icons";
import { Banner, Chips, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { useHub, useLivePrices, usePoll } from "../lib/hooks";
import type { Call, HubEvent, HubGame, LivePrice, Market } from "../lib/types";
import { useAuth } from "../lib/wallet";

const CallViewer = lazy(() => import("../components/CallViewer"));

const TILES = [
  { to: "/markets?c=sports", label: "Sports", icon: <IBall /> },
  { to: "/markets?c=politics", label: "Politics", icon: <ILandmark /> },
  { to: "/fvf", label: "FvF", icon: <ISwords /> },
  { to: "/calls", label: "Calls", icon: <IBolt /> },
  { to: "/updown", label: "5-min", icon: <IClock /> },
];
const HOME_ASSETS = ["BTC", "ETH", "SOL"];   // XRP/HYPE live on the 5-min page behind "Open more"

export function byLeague(games: HubGame[]): [string, HubGame[]][] {
  const m = new Map<string, HubGame[]>();
  for (const g of games) m.set(g.league, [...(m.get(g.league) || []), g]);
  return [...m.entries()].sort((a, b) => Number(b[1].some((g) => g.traded)) - Number(a[1].some((g) => g.traded)) || b[1].length - a[1].length);
}

export default function Home() {
  const nav = useNavigate();
  const now = useNow();
  const trade = useTrade();
  const live = useLivePrices();
  const hub = useHub();
  const crypto = usePoll("ud", () => api.markets("crypto", 60).then((r) => r.markets), 15000);
  const singles = usePoll("pol1", () => api.markets("politics", 8, false).then((r) => r.markets), 60000);
  const [chip, setChip] = useState("all");
  const [moreLeagues, setMoreLeagues] = useState(false);

  const games = hub.data?.games ?? [];
  const leagues = useMemo(() => byLeague(games), [games]);
  const chips = [{ id: "all", label: "All" }, ...leagues.filter(([l]) => l !== "Other").slice(0, 8).map(([l]) => ({ id: `lg:${l}`, label: l })),
    { id: "politics", label: "Politics" }, { id: "crypto", label: "Crypto" }];
  const sportsOn = chip === "all" || chip.startsWith("lg:");
  const politicsOn = chip === "all" || chip === "politics";
  const filtered = chip.startsWith("lg:") ? games.filter((g) => g.league === chip.slice(3)) : games;
  const groups = byLeague(filtered);

  const heroes = useMemo(() => {
    const xs = (crypto.data ?? []).filter((m) => m.extra.updown_asset && m.end_date && new Date(m.end_date).getTime() > now)
      .sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1));
    return HOME_ASSETS.map((a) => xs.find((x) => x.extra.updown_asset === a)).filter(Boolean) as Market[];
  }, [crypto.data, now]);
  const politics: HubEvent[] = (hub.data?.events ?? []).filter((e) => e.category === "politics");
  const world: HubEvent[] = politics.length ? politics : (hub.data?.events ?? []).filter((e) => e.category !== "sports");

  return (
    <div className="page2">
      <CallsRow />
      <nav className="tiles" aria-label="Hubs">{TILES.map((t) => <Link key={t.label} to={t.to} className="tile">{t.icon}{t.label}</Link>)}</nav>
      <Chips label="Categories" items={chips} value={chip} onChange={(c) => (c === "crypto" ? nav("/updown") : setChip(c))} />

      {sportsOn && (
        <section aria-label="Featured">
          <SectionHeader title="Featured" />
          <div className="feat-slot">
            {hub.err && !hub.data ? <Banner onRetry={hub.reload}>Couldn't load prices</Banner>
              : !hub.data && !crypto.data ? <FeatSkeleton />
                : <Featured heroes={chip === "all" ? heroes : []} games={filtered.slice(0, chip === "all" ? 3 : 5)} live={live} now={now}
                  onPick={(m, s) => trade({ market: m, side: s })} />}
          </div>
        </section>
      )}

      {politicsOn && (
        <section aria-label="Politics and world">
          <SectionHeader title="Politics & world" right={<button className="sec-a" onClick={() => nav("/markets?c=politics")}>See all</button>} />
          {!hub.data ? <div className="pcards"><Skel h={150} r={16} /><Skel h={150} r={16} /></div>
            : world.length || singles.data?.length ? (
              <div className="pcards">
                {world.slice(0, chip === "all" ? 2 : 10).map((e) => <EventCard key={e.id} e={e} />)}
                {chip !== "all" && (singles.data ?? []).map((m) => <PolCard key={m.id} m={m} now={now} onPick={(mm, s) => trade({ market: mm, side: s })} />)}
              </div>
            ) : <div className="empty2">Nothing open here right now.</div>}
        </section>
      )}

      {sportsOn && (
        <section aria-label="Upcoming" id="upcoming">
          <SectionHeader title="Upcoming" right={<FmtIcon />} />
          {!hub.data ? <RowsSkeleton n={4} /> : !groups.length ? <div className="empty2">No games open right now.</div>
            : <>
              {(moreLeagues || chip !== "all" ? groups : groups.slice(0, 3)).map(([lg, gs]) => (
                <div key={lg}>
                  <div className="league-h">{lg}</div>
                  <div className="list">{gs.slice(0, chip === "all" ? 6 : 40).map((g) => <MatchRow key={g.key} g={g} hideLeague />)}</div>
                </div>
              ))}
              {chip === "all" && groups.length > 3 && !moreLeagues && <button className="cta2" onClick={() => setMoreLeagues(true)}>More leagues ({groups.length - 3})</button>}
            </>}
        </section>
      )}
    </div>
  );
}

function Featured({ heroes, games, live, now, onPick }: { heroes: Market[]; games: HubGame[]; live: Record<string, LivePrice>; now: number; onPick: (m: Market, s: "YES" | "NO") => void }) {
  const [i, setI] = useState(0);
  const n = heroes.length + games.length;
  if (!n) return null;
  return (
    <>
      <div className="feat-wrap" onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}>
        {heroes.map((m) => <UpDownCard key={m.id} m={m} live={live[m.extra.updown_asset!]} now={now} onPick={onPick} />)}
        {games.map((g) => <FeaturedGame key={g.key} g={g} />)}
      </div>
      {n > 1 && <div className="dots" aria-hidden>{Array.from({ length: n }).map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>}
    </>
  );
}

function FeatSkeleton() {
  return (
    <div className="feat" aria-hidden>
      <Skel h={12} r={6} />
      <div className="feat-mid"><span className="feat-team"><Skel h={52} r={26} /></span><Skel h={22} r={6} /><span className="feat-team"><Skel h={52} r={26} /></span></div>
      <div className="pgrid n2"><Skel h={56} /><Skel h={56} /></div>
    </div>
  );
}

export function RowsSkeleton({ n }: { n: number }) {
  return (
    <div className="list" aria-hidden>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="mrow"><div className="mrow-l"><Skel h={10} r={5} /><Skel h={14} r={5} /><Skel h={14} r={5} /></div>
          <div className="mrow-p"><span style={{ width: 54 }}><Skel h={38} /></span><span style={{ width: 54 }}><Skel h={38} /></span></div></div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ friends' calls row
function CallsRow() {
  const { signedIn, user } = useAuth();
  const q = usePoll(`calls:${user?.id ?? 0}`, () => api.feed(), 20000);
  const [open, setOpen] = useState<number | null>(null);
  const calls: Call[] | null = q.err ? [] : q.data ? q.data.stories : null;
  const label = signedIn && (user?.following ?? 0) > 0 ? "Friends' calls" : "Top calls";
  return (
    <section aria-label={label}>
      <div className="calls-h">{label}</div>
      <div className="calls">
        <Link to="/markets" className="call" aria-label="Make your call">
          <span className="ring add"><span style={{ background: "transparent", color: "var(--brand-dot)" }}><IPlus size={22} /></span></span>
          <span className="h">Your call</span>
        </Link>
        {calls === null ? [0, 1, 2, 3].map((i) => <span key={i} className="call"><Skel h={58} r={29} /><Skel h={10} r={5} /></span>)
          : calls.map((c, k) => {
            const who = c.user?.handle ? `@${c.user.handle}` : `${c.user?.wallet.slice(0, 4)}…`;
            return (
              <button key={c.id} className="call" onClick={() => setOpen(k)} aria-label={`${who} picked ${c.outcome_label}`}>
                <span className={`ring ${c.side === "NO" ? "no" : ""}`}><span>{(c.user?.handle || c.user?.wallet || "?")[0].toUpperCase()}</span></span>
                <span className="h ellip">{who}</span>
                <span className={`tag ${c.side === "YES" ? "yes" : "no"}`}>{c.outcome_label.toUpperCase().slice(0, 5)}</span>
              </button>
            );
          })}
        <Link to="/leaders" className="call" aria-label="Find people to follow">
          <span className="ring find"><span><IUsers size={22} /></span></span>
          <span className="h">Find people</span>
        </Link>
      </div>
      {open != null && calls && calls[open] && <Suspense fallback={null}><CallViewer calls={calls} start={open} onClose={() => setOpen(null)} /></Suspense>}
    </section>
  );
}
