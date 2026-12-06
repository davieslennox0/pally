/** Sportsbook pieces: price button, market row, Up/Down hero + teaser cards. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { countdown, usd, windowLabel } from "../lib/format";
import { formatPrice, setFmt, usePriceFmt, validPrice } from "../lib/prefs";
import type { LivePrice, Market, Side } from "../lib/types";
import { ILock } from "./icons";

export type Pick = (m: Market, side: Side) => void;

export function PriceButton({ m, side, size = "md", label, onPick }: { m: Market; side: Side; size?: "md" | "lg" | "row"; label?: string; onPick: Pick }) {
  const fmt = usePriceFmt();
  const o = m.outcomes.find((x) => x.side === side)!;
  const off = !m.accepting_orders;
  return (
    <button type="button" className={`pb pb-${size} ${side === "YES" ? "pb-yes" : "pb-no"}`} disabled={off}
      aria-label={`${label ?? o.label} ${formatPrice(o.price, fmt)}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onPick(m, side); }}>
      <span className="pb-l">{label ?? o.label}</span>
      <span className="pb-p tnum">{off ? <ILock size={14} /> : formatPrice(o.price, fmt)}</span>
    </button>
  );
}

/** Odds | ¢ toggle for section headers. */
export function FmtIcon() {
  const fmt = usePriceFmt();
  return (
    <div className="seg-sm" role="radiogroup" aria-label="Price format">
      {(["odds", "cents"] as const).map((f) => <button key={f} role="radio" aria-checked={fmt === f} className={fmt === f ? "on" : ""} onClick={() => setFmt(f)}>{f === "odds" ? "Odds" : "¢"}</button>)}
    </div>
  );
}

const closes = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " · " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

/** "Will EDM Oilers win?" -> EDM; "Will Arsenal win?" -> ARS; "Will Real Madrid win?" -> RM. */
export function initialsOf(question: string): string {
  const m = question.match(/scored in (.+?)(?: vs\.? | @ | at )/i) || question.match(/^Will (?:the )?(.+?) (?:win|be|make|reach|finish)\b/i);
  const name = (m ? m[1] : question).trim();
  const code = name.match(/^([A-Z]{2,4})\b/);
  if (code) return code[1];
  const words = name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  return (words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join("") : name.slice(0, 3)).toUpperCase();
}

/** Team logo (World metadata, else TheSportsDB badge via the indexer); initials fallback. Fixed size: no layout shift. */
export function Crest({ m, size = 28 }: { m: Market; size?: number }) {
  const [broken, setBroken] = useState(false);
  const generic = !m.image || m.image.includes("/img/");
  if (m.image && !broken && !generic) return <span className="crest crest-img" style={{ width: size, height: size }} aria-hidden><img src={m.image} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} /></span>;
  const code = initialsOf(m.question);
  let h = 0; for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 360;
  return <span className="crest" style={{ width: size, height: size, background: `hsl(${h} 28% 38%)`, fontSize: size >= 44 ? 15 : size >= 28 ? 10 : 8 }} aria-hidden>{code}</span>;
}

export function MarketRow({ m, now, onPick, hideLeague }: { m: Market; now: number; onPick: Pick; hideLeague?: boolean }) {
  const soon = m.end_date && new Date(m.end_date).getTime() - now < 24 * 3600e3;
  return (
    <Link to={`/m/${m.id}`} className="mrow">
      <div className="mrow-l">
        <span className="mrow-meta">
          {!hideLeague && m.extra.league ? `${m.extra.league} · ` : ""}
          {m.end_date ? (soon ? <span className="clk">{countdown(m.end_date, now)}</span> : closes(m.end_date)) : (!validPrice(m.outcomes[0].price) ? "No offers yet" : m.extra.price_kind === "quote" ? "Live" : "Last traded")}
        </span>
        <span className="mrow-team">{!m.extra.updown_asset && <Crest m={m} size={22} />}<span className="mrow-q clamp2">{m.question}</span></span>
      </div>
      <div className="mrow-p">
        <PriceButton m={m} side="YES" onPick={onPick} />
        <PriceButton m={m} side="NO" onPick={onPick} />
      </div>
    </Link>
  );
}

/** Up/Down hero: countdown, price to beat, live Pyth price vs strike. */
export function UpDownCard({ m, live, now, onPick }: { m: Market; live?: LivePrice; now: number; onPick: Pick }) {
  const ptb = m.extra.price_to_beat ?? null;
  const cur = live?.price ?? m.extra.live_price ?? null;
  // Same oracle update at open and now (feed hasn't published since the window opened) = no move yet.
  const same = ptb != null && cur != null && (Math.abs(cur - ptb) < 1e-9 || (live?.publish_time != null && live.publish_time === m.extra.price_to_beat_time));
  const diff = ptb != null && cur != null && !same ? cur - ptb : null;
  const up = diff != null && diff > 0;
  const total = m.extra.start_time && m.end_date ? new Date(m.end_date).getTime() - new Date(m.extra.start_time).getTime() : 0;
  const left = m.end_date ? Math.max(0, new Date(m.end_date).getTime() - now) : 0;
  return (
    <article className="feat ud-card" aria-label={`${m.extra.updown_asset} up or down`}>
      <div className="feat-top"><b>LIVE</b><span className="t3">{m.extra.updown_asset} · {windowLabel(m)} window</span>
        <span className="ud-clock tnum" style={{ marginLeft: "auto" }}>{countdown(m.end_date, now)}</span></div>
      {total > 0 && <div className="ud-bar" aria-hidden><i style={{ width: `${100 - (left / total) * 100}%` }} /></div>}
      <Link to={`/m/${m.id}`} className="ud-mid">
        <div><small>Price to beat</small><b className="tnum">{ptb != null ? usd(ptb) : "—"}</b></div>
        <div style={{ textAlign: "right" }}>
          <small>{m.extra.updown_asset} now</small>
          <b className={`tnum ${diff == null ? "" : up ? "gain" : "loss"}`}>{cur != null ? usd(cur) : "—"}</b>
          {same ? <span className="ud-diff t3">● No oracle update since open</span>
            : diff != null && <span className={`ud-diff tnum ${up ? "gain" : "loss"}`}>{up ? "▲" : "▼"} {usd(Math.abs(diff))}</span>}
        </div>
      </Link>
      <div className="pgrid n2">
        <PriceButton m={m} side="YES" size="lg" label="Up" onPick={onPick} />
        <PriceButton m={m} side="NO" size="lg" label="Down" onPick={onPick} />
      </div>
      <div className="ud-src">{ptb != null ? m.extra.price_to_beat_source : "Price to beat not recorded for this window"}{live ? " · live price: Pyth on Solana" : ""}</div>
    </article>
  );
}

/** Small Up/Down teaser for the sportsbook home: links to the Up/Down page. */
export function UpDownTeaser({ m, live, now }: { m: Market; live?: LivePrice; now: number }) {
  const ptb = m.extra.price_to_beat ?? null;
  const cur = live?.price ?? null;
  const up = ptb != null && cur != null ? cur >= ptb : null;
  return (
    <Link to={`/updown?a=${m.extra.updown_asset}`} className="ud-teaser">
      <span className="row between"><b>{m.extra.updown_asset}</b><span className="clk tnum">{countdown(m.end_date, now)}</span></span>
      <span className={`tnum ${up == null ? "" : up ? "gain" : "loss"}`} style={{ fontWeight: 800 }}>{cur != null ? usd(cur) : "—"} {up == null ? "" : up ? "▲" : "▼"}</span>
      <span className="t3 tnum" style={{ fontSize: 11 }}>to beat {ptb != null ? usd(ptb) : "—"}</span>
    </Link>
  );
}

/** Featured card: crest, question, big Yes/No (World sports markets are one team / one line each). */
export function FeaturedCard({ m, onPick }: { m: Market; onPick: Pick }) {
  return (
    <article className="feat" aria-label={m.question}>
      <div className="feat-top"><span className="t3">{m.extra.league || "World"}</span>{m.end_date && <span className="t3" style={{ marginLeft: "auto" }}>{closes(m.end_date)}</span>}</div>
      <Link to={`/m/${m.id}`} className="feat-solo">
        <Crest m={m} size={60} />
        <span className="feat-q">{m.question}</span>
      </Link>
      <div className="feat-social">{validPrice(m.outcomes[0].price) ? `${Math.round(m.outcomes[0].price * 100)}% Yes` : "No offers yet"}</div>
      <div className="pgrid n2">
        <PriceButton m={m} side="YES" size="lg" onPick={onPick} />
        <PriceButton m={m} side="NO" size="lg" onPick={onPick} />
      </div>
    </article>
  );
}

/** Politics & world card. */
export function PolCard({ m, now, onPick }: { m: Market; now: number; onPick: Pick }) {
  const yes = m.outcomes[0].price;
  return (
    <article className="pcard">
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <Link to={`/m/${m.id}`} className="pcard-q grow">{m.question}</Link>
        {m.end_date && <span className="t3" style={{ fontSize: 11, flex: "none", paddingTop: 2 }}>{countdown(m.end_date, now)}</span>}
      </div>
      <div className="pbar" aria-hidden><i style={{ width: `${validPrice(yes) ? Math.round(yes * 100) : 0}%` }} /></div>
      <div className="pgrid n2">
        <PriceButton m={m} side="YES" size="row" onPick={onPick} />
        <PriceButton m={m} side="NO" size="row" onPick={onPick} />
      </div>
      <div className="t3" style={{ fontSize: 11 }}>{!validPrice(yes) ? "No trades yet" : m.volume >= 1000 ? `$${Math.round(m.volume).toLocaleString()} traded` : "Last traded"}</div>
    </article>
  );
}
