/** /app entry: markets list. Featured leverage strip, search, category chips, cards with live YES price, open interest
 *  and Long / Short (leverage, devnet). Crypto Up/Down 1h cards trade spot (mainnet) with Up / Down. */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTrade } from "../App";
import { ISearch } from "../components/icons";
import { api } from "../lib/api";
import { countdown, useNow, windowLabel } from "../lib/format";
import { usePoll } from "../lib/hooks";
import type { Market } from "../lib/types";
import { lev, money } from "./api";
import { SiteFooter } from "./Home";
import { midOf } from "./LevPanel";
import { LevStrip } from "./Strip";
import { Featured } from "./Featured";
import { MainnetPill } from "./ui";

type Cat = "all" | "sports" | "politics" | "culture" | "updown";
const CATS: { id: Cat; label: string }[] = [
  { id: "all", label: "All" }, { id: "sports", label: "Sports" }, { id: "politics", label: "Politics" }, { id: "culture", label: "Culture" }, { id: "updown", label: "Crypto Up/Down 1h" },
];

export default function MarketsHome() {
  const [cat, setCat] = useState<Cat>("all");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Market[] | null>(null);
  const list = usePoll(`mh:${cat}`, () => api.markets(cat === "updown" ? "crypto" : cat, cat === "all" ? 120 : 80).then((r) => r.markets), 20000);
  const stats = usePoll("levstats", () => lev.stats(), 30000);
  const now = useNow(30000);

  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return; }
    const t = setTimeout(() => api.search(q.trim(), 30).then((r) => setFound(r.markets)).catch(() => setFound([])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const markets = useMemo(() => {
    const xs = found ?? list.data ?? [];
    const live = xs.filter((m) => m.accepting_orders && (!m.end_date || new Date(m.end_date).getTime() > now));
    if (!found && cat === "updown") return live.filter((m) => m.extra.updown_asset && windowLabel(m) === "1h").sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1));
    const tradable = live.filter((m) => !m.extra.updown_asset);
    const p = (m: Market) => midOf(m);
    return tradable.filter((m) => { const v = p(m); return v != null && v >= 300 && v <= 9700; })
      .sort((a, b) => (stats.data?.oi[b.id] ?? 0) - (stats.data?.oi[a.id] ?? 0) || b.volume - a.volume);
  }, [found, list.data, cat, now, stats.data]);

  return (
    <div className="page2">
      <Featured />
      <LevStrip />
      <label className="mh-search">
        <ISearch size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search World markets, teams, people" aria-label="Search markets" />
      </label>
      {!found && (
        <div className="chips-x" role="tablist" aria-label="Categories">
          {CATS.map((c) => <button key={c.id} role="tab" aria-selected={cat === c.id} className={cat === c.id ? "on" : ""} onClick={() => setCat(c.id)}>{c.label}</button>)}
        </div>
      )}
      <div className="sec-h" style={{ margin: "14px 0 8px", minHeight: 0 }}>
        <h2 style={{ fontSize: 16 }}>{found ? `Results for “${q.trim()}”` : cat === "updown" ? "Up or Down, next hour" : "Markets"}</h2>
        {cat === "updown" && !found ? <MainnetPill /> : <span className="t3" style={{ fontSize: 12 }}>Long / Short on devnet</span>}
      </div>
      {list.err && !list.data ? <div className="note warn">{list.err}</div>
        : !list.data && !found ? <div className="col" style={{ gap: 8 }}>{[0, 1, 2, 3].map((i) => <span key={i} className="skel" style={{ height: 92, borderRadius: 14 }} />)}</div>
          : !markets.length ? <div className="empty2">Nothing open here right now.</div>
            : <div className="col" style={{ gap: 8 }}>{markets.slice(0, 60).map((m) => <MarketItem key={m.id} m={m} oi={stats.data?.oi[m.id] ?? 0} now={now} />)}</div>}
      <SiteFooter />
    </div>
  );
}

function MarketItem({ m, oi, now }: { m: Market; oi: number; now: number }) {
  const nav = useNavigate();
  const trade = useTrade();
  const ud = !!m.extra.updown_asset;
  const mid = midOf(m);
  const yes = m.outcomes[0];
  return (
    <article className="mh-card">
      <Link to={`/m/${m.id}`} className="mh-top">
        {m.image ? <img src={m.image} alt="" width={36} height={36} loading="lazy" /> : <span className="mh-ph" aria-hidden />}
        <span className="mh-txt">
          <span className="mh-meta">{[m.extra.league || m.event_title, m.end_date ? countdown(m.end_date, now) : null].filter(Boolean).join(" · ")}</span>
          <span className="mh-q clamp2">{m.question}</span>
        </span>
        <span className="mh-px tnum"><b>{mid != null ? `${Math.round(mid / 10) / 10}¢` : "—"}</b><small>{ud ? "Up" : yes?.label || "Yes"}</small></span>
      </Link>
      <div className="mh-bot">
        <span className="t3 tnum">{ud ? "Spot · mainnet" : oi ? `Open interest ${money(oi)}` : m.volume >= 1000 ? `$${Math.round(m.volume).toLocaleString()} traded` : "No open interest yet"}</span>
        {ud ? (
          <span className="mh-btns">
            <button className="rd-btn yes" onClick={() => trade({ market: m, side: "YES" })}>Up</button>
            <button className="rd-btn no" onClick={() => trade({ market: m, side: "NO" })}>Down</button>
          </span>
        ) : (
          <span className="mh-btns">
            <button className="rd-btn yes" onClick={() => nav(`/m/${m.id}?side=long`)}>Long</button>
            <button className="rd-btn no" onClick={() => nav(`/m/${m.id}?side=short`)}>Short</button>
          </span>
        )}
      </div>
    </article>
  );
}
