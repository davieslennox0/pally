/** Home: calls row → quick tiles → chips → featured → Politics & world → Live → Upcoming today. */
import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSession } from "./session";
import { FeaturedCard, leagueOf, LiveRow, MatchRow, PolCard } from "./cards";
import { useLiveScores } from "./live";
import { IBall, IClock, ILandmark, IPlus, ISwords, IUsers } from "./icons";
import { dayLabel, hub, useCached, useNow, type HubEvent, type HubGame } from "./lib";
import { api } from "../lib/api";
import type { Call } from "../lib/types";
import { Banner, Chips, FmtToggle, LeagueHead, SectionHeader, Skel } from "./ui";
import { ActivityStrip, SiteFooter } from "../lev/Home";
import { LevStrip } from "../lev/Strip";
import { ITrend } from "../components/icons";

const CallViewer = lazy(() => import("../components/CallViewer"));

export default function RdHome() {
  return <div className="page2"><Matchday /></div>;
}

const TILES = [
  { to: "/lev", label: "Leverage", icon: <ITrend /> },
  { to: "/leagues", label: "Leagues", icon: <IBall /> },
  { to: "/politics", label: "Politics", icon: <ILandmark /> },
  { to: "/fvf", label: "FvF", icon: <ISwords /> },
  { to: "/updown", label: "5-min", icon: <IClock /> },
];

function Matchday() {
  const { authenticated } = useSession();
  const nav = useNavigate();
  const now = useNow(30000);
  const games = useCached(`games:${authenticated}`, () => hub.games(80).then((r) => r.games));
  const pol = useCached("events:politics", () => hub.events("politics", "volume24hr", 12).then((r) => r.events));
  const [chip, setChip] = useState("all");

  const rank = (g: HubGame) => g.rank ?? 99;
  const scores = useLiveScores();
  const isLive = (g: HubGame) => g.status === "live" && !(g.game_id && scores.get(g.game_id)?.ended);
  const ended = (g: HubGame) => !!(g.game_id && scores.get(g.game_id)?.ended);
  const isToday = (g: HubGame) => !isLive(g) && !ended(g) && g.status !== "live" && dayLabel(g.start_time || g.end_date, now) === "Today";

  // chips in league-priority order; minor leagues only with games today, after the majors
  const lgs = useCached("leagues", () => hub.leagues());
  const logoOf = (name: string) => lgs.data?.find((x) => x.name === name)?.logo ?? null;
  const chips = useMemo(() => {
    const lg = new Map<string, { rank: number; vol: number; today: boolean }>();
    for (const g of games.data || []) {
      const l = leagueOf(g); if (l === "Sports") continue;
      const cur = lg.get(l) || { rank: rank(g), vol: 0, today: false };
      lg.set(l, { rank: Math.min(cur.rank, rank(g)), vol: cur.vol + g.volume, today: cur.today || isToday(g) || isLive(g) });
    }
    const majors = [...lg.entries()].filter(([, v]) => v.rank < 99).sort((a, b) => a[1].rank - b[1].rank);
    const minors = [...lg.entries()].filter(([, v]) => v.rank >= 99 && v.today).sort((a, b) => b[1].vol - a[1].vol).slice(0, 6);
    return [{ id: "all", label: "All" }, ...majors.map(([l]) => ({ id: `lg:${l}`, label: l, icon: logoOf(l) })), { id: "politics", label: "Politics" },
      ...minors.map(([l]) => ({ id: `lg:${l}`, label: l, icon: logoOf(l) })), { id: "crypto", label: "Crypto" }];
  }, [games.data, now, lgs.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const crypto = useCached(chip === "crypto" ? "events:crypto" : "noop", () => (chip === "crypto" ? hub.events("crypto", "volume24hr", 12).then((r) => r.events) : Promise.resolve([])));

  const sportsOn = chip === "all" || chip.startsWith("lg:");
  const politicsOn = chip === "all" || chip === "politics" || chip === "crypto";
  const filtered = (games.data || []).filter((g) => chip === "all" || !chip.startsWith("lg:") || leagueOf(g) === chip.slice(3));
  // priority leagues → top politics by volume → everything else by volume
  const upcoming = filtered.filter((g) => g.main.length && !isLive(g) && !ended(g));
  const majorsF = upcoming.filter((g) => rank(g) < 99).sort((a, b) => rank(a) - rank(b) || b.volume - a.volume);
  const othersF = upcoming.filter((g) => rank(g) >= 99).sort((a, b) => b.volume - a.volume);
  const topPol = chip === "all" ? (pol.data || []).slice().sort((a, b) => b.volume - a.volume)[0] : undefined;
  const featured: ({ kind: "game"; g: HubGame } | { kind: "pol"; e: HubEvent })[] = [
    ...majorsF.slice(0, 3).map((g) => ({ kind: "game" as const, g })),
    ...(topPol ? [{ kind: "pol" as const, e: topPol }] : []),
    ...[...majorsF.slice(3), ...othersF].map((g) => ({ kind: "game" as const, g })),
  ].slice(0, 5);
  const today = filtered.filter(isToday);
  const liveGames = filtered.filter(isLive).sort((a, b) => rank(a) - rank(b) || b.volume - a.volume);
  const [moreLive, setMoreLive] = useState(false);
  const byLeague = Object.entries(today.reduce<Record<string, HubGame[]>>((acc, g) => { (acc[leagueOf(g)] ||= []).push(g); return acc; }, {}))
    .sort((a, b) => Math.min(...a[1].map(rank)) - Math.min(...b[1].map(rank)) || b[1].reduce((s, g) => s + g.volume, 0) - a[1].reduce((s, g) => s + g.volume, 0));
  const [moreLeagues, setMoreLeagues] = useState(false);
  const events = chip === "crypto" ? crypto.data : pol.data;

  return (
    <>
      <LevStrip />
      <ActivityStrip />
      <CallsRow />
      <nav className="tiles" aria-label="Hubs">{TILES.map((t) => <Link key={t.label} to={t.to} className="tile">{t.icon}{t.label}</Link>)}</nav>
      <Chips label="Categories" items={chips} value={chip} onChange={setChip} />

      {sportsOn && liveGames.length > 0 && (
        <section aria-label="Live">
          <SectionHeader title="Live" live right={<FmtToggle />} />
          <div className="list">{liveGames.slice(0, moreLive ? 40 : 6).map((g) => <LiveRow key={g.key} g={g} live={g.game_id ? scores.get(g.game_id) : undefined} />)}</div>
          {liveGames.length > 6 && !moreLive && <button className="cta2" onClick={() => setMoreLive(true)}>All live games ({liveGames.length})</button>}
        </section>
      )}

      {sportsOn && (
        <section aria-label="Featured">
          <SectionHeader title="Featured" />
          <div className="feat-slot">
          {games.err && !games.data ? <Banner onRetry={games.reload}>Couldn't load prices</Banner>
            : !games.data ? <FeatSkeleton /> : featured.length ? <Featured items={featured} now={now} /> : null}
          </div>
        </section>
      )}

      {politicsOn && (
        <section aria-label="Politics and world">
          <SectionHeader title={chip === "crypto" ? "Crypto" : "Politics & world"} action="See all" onAction={() => nav("/politics")} />
          {!events ? <div className="pcards"><Skel h={150} r={16} /><Skel h={150} r={16} /></div>
            : events.length ? <div className="pcards">{events.slice(0, chip === "all" ? 2 : 8).map((e) => <PolCard key={e.id} ev={e} now={now} />)}</div>
              : <div className="empty2">Nothing open here right now.</div>}
        </section>
      )}

      {sportsOn && (
        <>
          <section aria-label="Upcoming today" id="upcoming">
            <SectionHeader title="Upcoming today" right={<FmtToggle />} />
            {!games.data ? <RowsSkeleton n={4} /> : !today.length ? <div className="empty2">No more games today.</div>
              : <>
                {(moreLeagues ? byLeague : byLeague.slice(0, 3)).map(([lg, gs]) => (
                  <div key={lg}>
                    <LeagueHead name={lg} logo={logoOf(lg)} />
                    <div className="list">{gs.slice(0, 8).map((g) => <MatchRow key={g.key} g={g} now={now} hideLeague />)}</div>
                  </div>
                ))}
                {byLeague.length > 3 && !moreLeagues && <button className="cta2" onClick={() => setMoreLeagues(true)}>More leagues ({byLeague.length - 3})</button>}
              </>}
          </section>
        </>
      )}
      <SiteFooter />
    </>
  );
}

function Featured({ items, now }: { items: ({ kind: "game"; g: HubGame } | { kind: "pol"; e: HubEvent })[]; now: number }) {
  const [i, setI] = useState(0);
  return (
    <>
      <div className="feat-wrap" onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}>
        {items.map((it) => it.kind === "game" ? <FeaturedCard key={it.g.key} g={it.g} now={now} />
          : <div key={it.e.id} className="feat feat-pol"><PolCard ev={it.e} now={now} /></div>)}
      </div>
      {items.length > 1 && <div className="dots" aria-hidden>{items.map((it, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>}
    </>
  );
}

function FeatSkeleton() {
  return (
    <div className="feat" aria-hidden>
      <Skel h={12} w={120} r={6} />
      <div className="feat-mid"><span className="feat-team"><Skel h={52} w={52} r={26} /></span><Skel h={22} w={60} r={6} /><span className="feat-team"><Skel h={52} w={52} r={26} /></span></div>
      <div className="pgrid n3"><Skel h={56} /><Skel h={56} /><Skel h={56} /></div>
    </div>
  );
}

export function RowsSkeleton({ n }: { n: number }) {
  return (
    <div className="list" aria-hidden>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="mrow"><div className="mrow-l"><Skel h={10} w={90} r={5} /><Skel h={14} w="70%" r={5} /><Skel h={14} w="60%" r={5} /></div>
          <div className="mrow-p"><Skel h={46} w={52} /><Skel h={46} w={52} /><Skel h={46} w={52} /></div></div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ friends' calls row (Pally calls)
function CallsRow() {
  const { authenticated, me } = useSession();
  const q = useCached(`calls2:${authenticated}`, () => api.feed());
  const calls: Call[] | null = q.err ? [] : q.data ? q.data.stories : null;
  const [open, setOpen] = useState<number | null>(null);
  const label = authenticated && (me?.following ?? 0) > 0 ? "Friends' calls" : "Top calls";
  return (
    <section aria-label={label}>
      <div className="calls-h">{label}</div>
      <div className="calls">
        <Link to="/markets" className="call" aria-label="Make your call">
          <span className="ring add"><span style={{ background: "transparent", color: "var(--brand-dot)" }}><IPlus size={22} /></span></span>
          <span className="h">Your call</span>
        </Link>
        {calls === null ? [0, 1, 2, 3].map((i) => <span key={i} className="call"><Skel h={58} w={58} r={29} /><Skel h={10} w={44} r={5} /></span>)
          : calls.map((c, k) => {
            const who = c.user?.handle ? `@${c.user.handle}` : `${(c.user?.wallet || "").slice(0, 4)}…`;
            const yes = c.side === "YES";
            return (
              <button key={c.id} className="call" onClick={() => setOpen(k)} aria-label={`${who} picked ${c.outcome_label}`}>
                <span className={`ring ${yes ? "" : "no"}`}><span>{(c.user?.handle || c.user?.wallet || "?")[0].toUpperCase()}</span></span>
                <span className="h ellip">{who}</span>
                <span className={`tag ${yes ? "yes" : "no"}`}>{c.outcome_label.toUpperCase().slice(0, 5)}</span>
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
