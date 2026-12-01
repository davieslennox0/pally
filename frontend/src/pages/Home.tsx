/** Home: calls row → quick tiles → chips → featured → Politics & world → Up or Down → Upcoming by league. */
import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTrade } from "../App";
import { FeaturedCard, FmtIcon, MarketRow, PolCard, UpDownTeaser } from "../components/MarketCards";
import { IBall, IBolt, IClock, ILandmark, IPlus, ISwords, IUsers } from "../components/icons";
import { Banner, Chips, FooterNote, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { useLivePrices, usePoll } from "../lib/hooks";
import type { Call, Market } from "../lib/types";
import { useAuth } from "../lib/wallet";

const CallViewer = lazy(() => import("../components/CallViewer"));

const TILES = [
  { to: "/markets?c=sports", label: "Sports", icon: <IBall /> },
  { to: "/markets?c=politics", label: "Politics", icon: <ILandmark /> },
  { to: "/fvf", label: "FvF", icon: <ISwords /> },
  { to: "/calls", label: "Calls", icon: <IBolt /> },
  { to: "/updown", label: "5-min", icon: <IClock /> },
];
const ASSETS = ["BTC", "ETH", "SOL", "XRP", "HYPE"];
const priced = (m: Market) => m.outcomes[0].price != null;

export function groupByLeague(ms: Market[]): [string, Market[]][] {
  const g = new Map<string, Market[]>();
  for (const m of ms) {
    const k = m.extra.league || (m.extra.category === "politics" ? "Politics" : m.extra.category === "sports" ? "More sports" : "World");
    g.set(k, [...(g.get(k) || []), m]);
  }
  return [...g.entries()].sort((a, b) => b[1].filter(priced).length - a[1].filter(priced).length || b[1].length - a[1].length);
}

export default function Home() {
  const nav = useNavigate();
  const now = useNow();
  const trade = useTrade();
  const live = useLivePrices();
  const sports = usePoll("sb", () => api.markets("sports", 150).then((r) => r.markets), 20000);
  const pol = usePoll("pol", () => api.markets("politics", 12).then((r) => r.markets), 60000);
  const crypto = usePoll("ud", () => api.markets("crypto", 60).then((r) => r.markets), 15000);
  const [chip, setChip] = useState("all");
  const pick = (m: Market, side: "YES" | "NO") => trade({ market: m, side });

  const groups = useMemo(() => groupByLeague(sports.data ?? []), [sports.data]);
  const chips = [{ id: "all", label: "All" }, ...groups.slice(0, 8).map(([l]) => ({ id: `lg:${l}`, label: l })),
    { id: "politics", label: "Politics" }, { id: "crypto", label: "Crypto" }];

  const sportsOn = chip === "all" || chip.startsWith("lg:");
  const politicsOn = chip === "all" || chip === "politics";
  const cryptoOn = chip === "all" || chip === "crypto";
  const shownGroups = chip.startsWith("lg:") ? groups.filter(([l]) => l === chip.slice(3)) : groups;
  // Featured: the most-traded market per league, priced first.
  const featured = shownGroups.map(([, ms]) => ms.find(priced) ?? ms[0]).filter(Boolean).slice(0, 5);
  const teasers = useMemo(() => {
    const xs = (crypto.data ?? []).filter((m) => m.extra.updown_asset && m.end_date && new Date(m.end_date).getTime() > now)
      .sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1));
    return ASSETS.map((a) => xs.find((x) => x.extra.updown_asset === a)).filter(Boolean) as Market[];
  }, [crypto.data, now]);
  const [moreLeagues, setMoreLeagues] = useState(false);

  return (
    <div className="page2">
      <CallsRow />
      <nav className="tiles" aria-label="Hubs">{TILES.map((t) => <Link key={t.label} to={t.to} className="tile">{t.icon}{t.label}</Link>)}</nav>
      <Chips label="Categories" items={chips} value={chip} onChange={setChip} />

      {sportsOn && (
        <section aria-label="Featured">
          <SectionHeader title="Featured" />
          <div className="feat-slot">
            {sports.err && !sports.data ? <Banner onRetry={sports.reload}>Couldn't load prices</Banner>
              : !sports.data ? <FeatSkeleton /> : featured.length ? <Featured items={featured} onPick={pick} /> : null}
          </div>
        </section>
      )}

      {politicsOn && (
        <section aria-label="Politics and world">
          <SectionHeader title="Politics & world" right={<button className="sec-a" onClick={() => nav("/markets?c=politics")}>See all</button>} />
          {!pol.data ? <div className="pcards"><Skel h={150} r={16} /><Skel h={150} r={16} /></div>
            : pol.data.length ? <div className="pcards">{pol.data.slice(0, chip === "all" ? 2 : 10).map((m) => <PolCard key={m.id} m={m} now={now} onPick={pick} />)}</div>
              : <div className="empty2">Nothing open here right now.</div>}
        </section>
      )}

      {cryptoOn && (
        <section aria-label="Up or Down">
          <SectionHeader title="Up or Down" live right={<button className="sec-a" onClick={() => nav("/updown")}>Open</button>} />
          {!crypto.data ? <div className="ud-teasers"><Skel h={76} /><Skel h={76} /><Skel h={76} /></div>
            : !teasers.length ? <div className="empty2">No windows open right now.</div>
              : <div className="ud-teasers">{teasers.map((m) => <UpDownTeaser key={m.id} m={m} live={live[m.extra.updown_asset!]} now={now} />)}</div>}
        </section>
      )}

      {sportsOn && (
        <section aria-label="Upcoming" id="upcoming">
          <SectionHeader title="Upcoming" right={<FmtIcon />} />
          {!sports.data ? <RowsSkeleton n={4} /> : !shownGroups.length ? <div className="empty2">No games open right now.</div>
            : <>
              {(moreLeagues || chip !== "all" ? shownGroups : shownGroups.slice(0, 3)).map(([lg, ms]) => (
                <div key={lg}>
                  <div className="league-h">{lg}</div>
                  <div className="list">{ms.slice(0, chip === "all" ? 8 : 60).map((m) => <MarketRow key={m.id} m={m} now={now} onPick={pick} hideLeague />)}</div>
                </div>
              ))}
              {chip === "all" && shownGroups.length > 3 && !moreLeagues && <button className="cta2" onClick={() => setMoreLeagues(true)}>More leagues ({shownGroups.length - 3})</button>}
            </>}
        </section>
      )}
      <FooterNote />
    </div>
  );
}

function Featured({ items, onPick }: { items: Market[]; onPick: (m: Market, s: "YES" | "NO") => void }) {
  const [i, setI] = useState(0);
  return (
    <>
      <div className="feat-wrap" onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}>
        {items.map((m) => <FeaturedCard key={m.id} m={m} onPick={onPick} />)}
      </div>
      {items.length > 1 && <div className="dots" aria-hidden>{items.map((m, k) => <i key={m.id} className={k === i ? "on" : ""} />)}</div>}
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
        <div key={i} className="mrow"><div className="mrow-l"><Skel h={10} r={5} /><Skel h={14} r={5} /></div>
          <div className="mrow-p"><span style={{ width: 54 }}><Skel h={38} /></span><span style={{ width: 54 }}><Skel h={38} /></span></div></div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ friends' calls row (stories)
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
