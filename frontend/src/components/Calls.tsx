import { Link } from "react-router-dom";
import { cents, countdown, signed, timeAgo, usd, who } from "../lib/format";
import type { Call } from "../lib/types";
import { Avatar } from "./ui";

export function Stories({ calls, onOpen }: { calls: Call[]; onOpen: (c: Call) => void }) {
  if (!calls.length) return <div className="calls"><div className="calls-empty">Friends' calls show up here. Post one to start.</div></div>;
  return (
    <div className="calls" aria-label="Latest calls from friends">
      {calls.map((c) => (
        <button key={c.id} className="call" onClick={() => onOpen(c)} aria-label={`${who(c.user)} called ${c.outcome_label} on ${c.question}`}>
          <span className={`ring ${c.side === "NO" ? "no" : ""}`}><span><Avatar name={who(c.user)} size={50} /></span></span>
          <span className="h ellip">{who(c.user)}</span>
          <span className={`tag ${c.side === "YES" ? "yes" : "no"}`}>{c.outcome_label}</span>
        </button>
      ))}
    </div>
  );
}

export function CallCard({ c, now, onCopy, onFade }: { c: Call; now: number; onCopy?: (c: Call) => void; onFade?: (c: Call) => void }) {
  const open = c.status === "open";
  const other = c.side === "YES" ? (c.outcome_label === "Up" ? "Down" : "No") : (c.outcome_label === "Down" ? "Up" : "Yes");
  return (
    <article className={`callcard ${c.side === "YES" ? "yes" : "no"}`}>
      <div className="row" style={{ gap: 10 }}>
        <Link to={c.user ? `/u/${c.user.handle || c.user.wallet}` : "#"}><Avatar name={who(c.user)} size={36} /></Link>
        <div className="grow">
          <Link to={c.user ? `/u/${c.user.handle || c.user.wallet}` : "#"} style={{ fontWeight: 800 }}>{who(c.user)}</Link>
          <div className="t3" style={{ fontSize: 12 }}>{timeAgo(c.created_at, now)} · {c.tx_sig ? "traded" : "call · no trade attached"}</div>
        </div>
        {open ? <span className="t3 tnum" style={{ fontSize: 12 }}>{countdown(c.end_date, now)}</span>
          : <span className={`tag ${c.status === "won" ? "yes" : "no"}`}>{c.status === "won" ? "Won" : c.status === "lost" ? "Lost" : c.status}</span>}
      </div>
      <Link to={`/c/${c.id}`} className="callcard-body">
        <span className={`callcard-side ${c.side === "YES" ? "yes" : "no"}`}>{c.outcome_label}</span>
        <span className="grow">
          <b className="clamp2">{c.question}</b>
          <span className="t3 tnum" style={{ fontSize: 12 }}>{c.amount} CASH @ {cents(c.price)}{c.price_to_beat ? ` · to beat ${usd(c.price_to_beat)}` : ""}{c.pnl != null ? ` · ${signed(c.pnl)} CASH` : ""}</span>
        </span>
      </Link>
      {open && (onCopy || onFade) && (
        <div className="pgrid n2">
          <button className="side-btn copy" onClick={() => onCopy?.(c)}><span>Copy</span><b>{c.outcome_label}</b></button>
          <button className="side-btn fade" onClick={() => onFade?.(c)}><span>Fade</span><b>{other}</b></button>
        </div>
      )}
      {(c.copies > 0 || c.fades > 0) && <div className="t3" style={{ fontSize: 12 }}>{c.copies} copied · {c.fades} faded</div>}
    </article>
  );
}
