import { Link } from "react-router-dom";
import { cents, countdown, usd, windowLabel } from "../lib/format";
import type { LivePrice, Market, Side } from "../lib/types";

export type Pick = (m: Market, side: Side) => void;

function SideButtons({ m, onPick, big }: { m: Market; onPick: Pick; big?: boolean }) {
  return (
    <div className="pgrid n2">
      {m.outcomes.map((o) => (
        <button key={o.side} type="button" className={`side-btn ${o.side === "YES" ? "yes" : "no"} ${big ? "big" : ""}`}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onPick(m, o.side); }} aria-label={`${o.label} ${cents(o.price)}`}>
          <span>{o.label}</span><b className="tnum">{cents(o.price)}</b>
        </button>
      ))}
    </div>
  );
}

/** Hero: Up/Down market with countdown, price to beat, and the live Pyth price against it. */
export function UpDownCard({ m, live, now, onPick }: { m: Market; live?: LivePrice; now: number; onPick: Pick }) {
  const ptb = m.extra.price_to_beat ?? null;
  const cur = live?.price ?? m.extra.live_price ?? null;
  const diff = ptb != null && cur != null ? cur - ptb : null;
  const up = diff != null && diff >= 0;
  const total = m.extra.start_time && m.end_date ? new Date(m.end_date).getTime() - new Date(m.extra.start_time).getTime() : 0;
  const left = m.end_date ? Math.max(0, new Date(m.end_date).getTime() - now) : 0;
  return (
    <Link to={`/m/${m.id}`} className="ud-card">
      <div className="ud-top">
        <span className="ud-asset">{m.extra.updown_asset}</span>
        <span className="ud-win">{windowLabel(m)} · Up or Down</span>
        <span className="ud-clock tnum" aria-label="Time left">{countdown(m.end_date, now)}</span>
      </div>
      {total > 0 && <div className="ud-bar" aria-hidden><i style={{ width: `${100 - (left / total) * 100}%` }} /></div>}
      <div className="ud-mid">
        <div>
          <small>Price to beat</small>
          <b className="tnum">{ptb != null ? usd(ptb) : "—"}</b>
        </div>
        <div style={{ textAlign: "right" }}>
          <small>Live {m.extra.updown_asset}</small>
          <b className={`tnum ${diff == null ? "" : up ? "gain" : "loss"}`}>{cur != null ? usd(cur) : "—"}</b>
          {diff != null && <span className={`ud-diff tnum ${up ? "gain" : "loss"}`}>{up ? "▲" : "▼"} {usd(Math.abs(diff))}</span>}
        </div>
      </div>
      <SideButtons m={m} onPick={onPick} big />
      <div className="ud-src">{ptb != null ? m.extra.price_to_beat_source : m.extra.price_to_beat_source || "Price to beat not recorded for this window"}{live ? " · live: Pyth on Solana" : ""}</div>
    </Link>
  );
}

export function MarketCard({ m, now, onPick }: { m: Market; now: number; onPick: Pick }) {
  const yes = m.outcomes[0]?.price;
  return (
    <Link to={`/m/${m.id}`} className="pcard mk-card">
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        {m.image && <img src={m.image} alt="" width={36} height={36} className="mk-img" loading="lazy" />}
        <span className="pcard-q grow">{m.question}</span>
        {m.end_date && <span className="t3 tnum" style={{ fontSize: 11, flex: "none", paddingTop: 2 }}>{countdown(m.end_date, now)}</span>}
      </div>
      {yes != null && <div className="pbar" aria-hidden><i style={{ width: `${Math.round(yes * 100)}%` }} /></div>}
      <SideButtons m={m} onPick={onPick} />
      <div className="t3" style={{ fontSize: 11 }}>{yes == null ? "No trades seen yet" : "Last traded"}{m.volume ? ` · ${m.volume.toFixed(0)} CASH seen` : ""}</div>
    </Link>
  );
}
