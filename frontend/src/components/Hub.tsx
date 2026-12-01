/** Fade's sportsbook pieces over World data: game row, featured game, event card (ranked), hub price button. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useTrade } from "../App";
import { api } from "../lib/api";
import { formatPrice, usePriceFmt, validPrice } from "../lib/prefs";
import type { HubEvent, HubGame, HubLeg, Side } from "../lib/types";

export const traded = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}K CASH traded` : `${Math.round(v)} CASH traded`);

/** Price button for a hub leg: loads the World market, then opens the trade sheet on that side. */
export function LegButton({ leg, side = "YES", size = "md", label, bare }: { leg: HubLeg; side?: Side; size?: "md" | "lg" | "row"; label: string; bare?: boolean }) {
  const fmt = usePriceFmt();
  const trade = useTrade();
  const [busy, setBusy] = useState(false);
  const price = side === "YES" ? leg.yes : leg.no;
  async function go(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    setBusy(true);
    const m = await api.market(leg.market_id).catch(() => null);
    setBusy(false);
    if (m) trade({ market: m, side });
  }
  return (
    <button type="button" className={`pb pb-${size}`} disabled={busy} onClick={go} aria-label={`${label} ${formatPrice(price, fmt)}`}>
      {!bare && <span className="pb-l">{label}</span>}
      <span className="pb-p tnum">{formatPrice(price, fmt)}</span>
    </button>
  );
}

export function TeamCrest({ name, logo, size = 28 }: { name: string; logo?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (logo && !broken && !logo.includes("/img/")) {
    return <span className="crest crest-img" style={{ width: size, height: size }} aria-hidden>
      <img src={logo} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} /></span>;
  }
  const code = (name.match(/^([A-Z]{2,4})\b/)?.[1]) || name.split(/\s+/).slice(0, 3).map((w) => w[0]).join("").toUpperCase() || "?";
  let h = 0; for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 360;
  return <span className="crest" style={{ width: size, height: size, background: `hsl(${h} 30% 40%)`, fontSize: size >= 44 ? 14 : 9 }} aria-hidden>{code}</span>;
}

const gameUrl = (g: HubGame) => `/g/${encodeURIComponent(g.key)}`;

export function MatchRow({ g, hideLeague }: { g: HubGame; hideLeague?: boolean }) {
  return (
    <Link to={gameUrl(g)} className="mrow" state={{ game: g }}>
      <div className="mrow-l">
        <span className="mrow-meta">{hideLeague ? "" : `${g.league} · `}{g.traded ? traded(g.volume) : `${g.market_count} markets`}</span>
        <span className="mrow-team"><TeamCrest name={g.teams[0]} logo={g.logos[0]} /><span className="clamp2">{g.teams[0]}</span></span>
        <span className="mrow-team"><TeamCrest name={g.teams[1]} logo={g.logos[1]} /><span className="clamp2">{g.teams[1]}</span></span>
      </div>
      <div className="mrow-p">
        <LegButton leg={g.main[0]} label="1" />
        <LegButton leg={g.main[1]} label="2" />
      </div>
    </Link>
  );
}

export function FeaturedGame({ g }: { g: HubGame }) {
  return (
    <article className="feat" aria-label={g.key}>
      <div className="feat-top"><span className="t3">{g.league}</span></div>
      <Link to={gameUrl(g)} className="feat-mid" state={{ game: g }}>
        <span className="feat-team"><TeamCrest name={g.teams[0]} logo={g.logos[0]} size={52} /><span>{g.teams[0]}</span></span>
        <span><span className="kick">VS</span><span className="t3" style={{ display: "block", fontSize: 12, marginTop: 4 }}>{g.market_count} markets</span></span>
        <span className="feat-team"><TeamCrest name={g.teams[1]} logo={g.logos[1]} size={52} /><span>{g.teams[1]}</span></span>
      </Link>
      <div className="feat-social">{g.traded ? traded(g.volume) : "No trades yet. Be first."}</div>
      <div className="pgrid n2">
        <LegButton leg={g.main[0]} size="lg" label={g.teams[0]} />
        <LegButton leg={g.main[1]} size="lg" label={g.teams[1]} />
      </div>
    </article>
  );
}

/** Politics & world card: ranked outcomes with a bar each, price, "+N more". */
export function EventCard({ e }: { e: HubEvent }) {
  return (
    <article className="pcard">
      <Link to={`/e/${encodeURIComponent(e.id)}`} className="pcard-q">{e.title}</Link>
      <div>
        {e.outcomes.map((o) => (
          <div key={o.market_id} className="prow2">
            <span className="prow2-n"><span className="clamp2">{o.name}</span><span className="pbar3" aria-hidden><i style={{ width: `${validPrice(o.yes) ? Math.max(1, Math.round(o.yes * 100)) : 0}%` }} /></span></span>
            <LegButton leg={o} size="row" bare label={o.name} />
          </div>
        ))}
        {e.more > 0 && <Link to={`/e/${encodeURIComponent(e.id)}`} className="sec-a" style={{ display: "inline-flex", alignItems: "center" }}>+{e.more} more</Link>}
      </div>
      <div className="t3" style={{ fontSize: 11 }}>{e.traded ? traded(e.volume) : "No trades yet"}</div>
    </article>
  );
}
