/** Full-screen story viewer for calls: tap left/right to move, Copy or Fade at the bottom. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cents, countdown, timeAgo, usd, useNow, who } from "../lib/format";
import type { Call } from "../lib/types";
import { useCopyFade } from "../pages/Feed";
import { IX } from "./icons";
import { Avatar } from "./ui";

export default function CallViewer({ calls, start, onClose }: { calls: Call[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const now = useNow();
  const cf = useCopyFade();
  const c = calls[i];
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") setI((x) => Math.min(x + 1, calls.length - 1)); if (e.key === "ArrowLeft") setI((x) => Math.max(x - 1, 0)); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose, calls.length]);
  const open = c.status === "open";
  const other = c.side === "YES" ? (c.outcome_label === "Up" ? "Down" : "No") : (c.outcome_label === "Down" ? "Up" : "Yes");
  return (
    <div className="rd-overlay" role="dialog" aria-label={`Call by ${who(c.user)}`}>
      <div className="rd-progress" aria-hidden>{calls.map((_, k) => <i key={k} className={k <= i ? "on" : ""} />)}</div>
      <div className="row between" style={{ margin: "12px 0" }}>
        <Link to={`/u/${c.user?.handle || c.user?.wallet}`} onClick={onClose} className="row" style={{ gap: 10 }}>
          <Avatar name={who(c.user)} size={36} />
          <div><b>{who(c.user)}</b> <span className="t3" style={{ fontSize: 12 }}>{timeAgo(c.created_at, now)}</span></div>
        </Link>
        <button className="rd-icon-btn" aria-label="Close" onClick={onClose}><IX size={20} /></button>
      </div>
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", position: "relative" }}>
        <div className={`story-card ${c.side === "YES" ? "yes" : "no"}`} style={{ gridColumn: "1 / -1", gridRow: 1 }}>
          <span className="t3" style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase" }}>{who(c.user)} called</span>
          <span className="story-side">{c.outcome_label}</span>
          <h2 className="story-q">{c.question}</h2>
          <div className="story-kv">
            <span><small>Stake</small><b className="tnum">{c.amount} CASH</b></span>
            <span><small>Price</small><b className="tnum">{cents(c.price)}</b></span>
            <span><small>{open ? "Closes" : "Result"}</small><b className="tnum">{open ? countdown(c.end_date, now) || "—" : c.status === "won" ? "Won" : "Lost"}</b></span>
          </div>
          {c.price_to_beat ? <span className="t3 tnum" style={{ fontSize: 12 }}>Price to beat {usd(c.price_to_beat)}</span> : null}
          <span className="t3" style={{ fontSize: 12 }}>{c.copies} copied · {c.fades} faded · {c.tx_sig ? "traded on-chain" : "call, no trade attached"}</span>
        </div>
        <button aria-label="Previous call" disabled={i === 0} onClick={() => setI(i - 1)} style={{ gridColumn: 1, gridRow: 1, opacity: 0 }} />
        <button aria-label="Next call" onClick={() => (i < calls.length - 1 ? setI(i + 1) : onClose())} style={{ gridColumn: 2, gridRow: 1, opacity: 0 }} />
      </div>
      <div className="rd-sides" style={{ marginTop: 14 }}>
        <button className="rd-btn ink" disabled={!open} style={{ minHeight: 52 }} onClick={() => { onClose(); void cf(c, "copy"); }}>Copy · {c.outcome_label}</button>
        <button className="rd-btn line" disabled={!open} style={{ minHeight: 52 }} onClick={() => { onClose(); void cf(c, "fade"); }}>Fade · {other}</button>
      </div>
    </div>
  );
}
