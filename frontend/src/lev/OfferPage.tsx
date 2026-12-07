/** /o/:contract — one leverage offer/contract. Open: fade it (disabled when stale). Settled: a shareable result card. */
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { IBack } from "../components/icons";
import { countdown, useNow } from "../lib/format";
import { usePoll } from "../lib/hooks";
import { useAuth } from "../lib/wallet";
import { c, explorerAddr, explorerTx, lev, money, otherSide, reasonText, sideOf, type LevRow, type LevSide } from "./api";
import { BandBar, DevnetPill, STAGE, useLevTx } from "./ui";

export default function OfferPage() {
  const { contract = "" } = useParams();
  const r = usePoll(`levoffer:${contract}`, () => lev.offer(contract), 6000);
  const nav = useNavigate();
  const back = <button className="rd-btn line" style={{ marginBottom: 8 }} onClick={() => (history.length > 1 ? nav(-1) : nav("/"))}><IBack size={18} />Back</button>;
  if (r.err && !r.data) return <div className="rd-page">{back}<div className="note warn">{r.err}</div></div>;
  if (!r.data) return <div className="rd-page">{back}<div className="empty2">Loading…</div></div>;
  const o = r.data;
  return (
    <div className="rd-page">
      {back}
      {o.state === "settled" && o.settlement ? <ShareCard r={o} /> : <Live r={o} reload={r.reload} />}
      <div className="t3" style={{ fontSize: 12, marginTop: 14, lineHeight: 1.6 }}>
        Contract <a className="link2" href={explorerAddr(o.contract)} target="_blank" rel="noreferrer">{o.contract.slice(0, 6)}…</a>
        {" · "}<a className="link2" href={explorerTx(o.created_sig)} target="_blank" rel="noreferrer">created</a>
        {o.accepted_sig && <>{" · "}<a className="link2" href={explorerTx(o.accepted_sig)} target="_blank" rel="noreferrer">faded</a></>}
        {o.settlement && <>{" · "}<a className="link2" href={explorerTx(o.settlement.sig)} target="_blank" rel="noreferrer">settled</a></>}
      </div>
    </div>
  );
}

function Live({ r, reload }: { r: LevRow; reload: () => void }) {
  const now = useNow(1000);
  const { wallet } = useAuth();
  const tx = useLevTx();
  const stale = r.stale || tx.err === "Price moved — offer stale.";
  const by = r.maker_label || `${r.maker.slice(0, 4)}…${r.maker.slice(-4)}`;
  const mark = r.mark_bps ?? (r.market?.mid != null ? Math.round(r.market.mid * 10000) : null);
  const mine = sideOf(r, wallet);
  return (
    <section className="rd-card" style={{ padding: 16 }}>
      <div className="row between"><span className={`tag ${r.maker_side === "long" ? "yes" : "no"}`}>{by} · {r.maker_side} {r.leverage}x</span><DevnetPill /></div>
      <h1 className="rd-h" style={{ fontSize: 20, margin: "10px 0 4px" }}>{r.market?.question}</h1>
      <div className="t3" style={{ fontSize: 13 }}>{money(r.maker_margin)} at {c(r.entry_bps)} · {r.state === "open" ? `offer ends in ${countdown(new Date(r.offer_expiry_ts * 1000).toISOString(), now)}` : r.state === "matched" ? "live contract" : "cancelled"}</div>
      <BandBar r={r} side={mine ?? r.maker_side} mark={mark} />
      {r.state === "open" && !mine && (
        <>
          <p className="t2" style={{ fontSize: 14, margin: "10px 0" }}>Fade it: you go {otherSide(r.maker_side) === "long" ? "Long" : "Short"}, risking {money(r.taker_margin)} to win {money(r.maker_margin)}.</p>
          {tx.err && !stale && <div className="note warn">{tx.err}</div>}
          <button className="cta" disabled={stale || !r.fadeable || tx.busy} onClick={async () => { if (await tx.run((w) => lev.accept(w, r.contract))) reload(); }}>
            {stale ? "Price moved — offer stale" : r.expired ? "Offer expired" : tx.busy ? STAGE[tx.stage] : `Fade ${by}`}</button>
        </>
      )}
      {r.state === "open" && mine && <div className="note">Your offer. Waiting for someone to fade it.</div>}
      {r.state === "matched" && <div className="note">Live: settles when the price touches {c(r.lower_bps)} or {c(r.upper_bps)}, when the market resolves, or at expiry.</div>}
    </section>
  );
}

/** The result card people share: market, side, result, where it settled, band. */
export function ShareCard({ r }: { r: LevRow }) {
  const { wallet } = useAuth();
  const s = r.settlement!;
  const viewer = sideOf(r, wallet);
  const side: LevSide = viewer ?? (s.long_payout >= s.short_payout ? "long" : "short");      // a visitor sees the winner's side
  const holder = side === r.maker_side ? r.maker : r.taker;
  const margin = side === r.maker_side ? r.maker_margin : r.taker_margin;
  const payout = side === "long" ? s.long_payout : s.short_payout;
  const pnl = payout - margin;
  const pct = margin ? Math.round((pnl / margin) * 100) : 0;
  const name = (side === r.maker_side ? r.maker_label : r.taker_label) || (holder ? `${holder.slice(0, 4)}…${holder.slice(-4)}` : "");
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = location.href;
    const text = `${side === "long" ? "Long" : "Short"} ${r.leverage}x on “${r.market?.question}”: ${pnl >= 0 ? "+" : "−"}$${Math.abs(pnl).toFixed(2)} on Pally`;
    if (navigator.share) { await navigator.share({ title: "Pally", text, url }).catch(() => undefined); return; }
    await navigator.clipboard.writeText(`${text} ${url}`).catch(() => undefined);
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  }
  return (
    <>
      <article className={`share-card ${pnl >= 0 ? "win" : "lose"}`} aria-label="Result">
        <div className="row between"><span className="mark" style={{ minHeight: 0, color: "inherit" }}>pally<i>.</i></span><span className="net-pill dev on-dark">DEVNET · pUSDC</span></div>
        <div className="sc-q">{r.market?.question}</div>
        <div className="row" style={{ gap: 8, marginTop: 6 }}><span className={`tag ${side === "long" ? "yes" : "no"}`}>{side} {r.leverage}x</span><span className="sc-who">{name}</span></div>
        <div className="sc-pnl tnum">{pnl >= 0 ? "+" : "−"}${Math.abs(pnl).toFixed(2)}<small>{pnl >= 0 ? "+" : ""}{pct}%</small></div>
        <div className="sc-sub tnum">{money(margin)} in · {money(payout)} out · {reasonText(s.reason)} at {c(s.price_bps)}</div>
        <BandBar r={r} side={side} mark={s.price_bps} />
      </article>
      <div className="rd-sides" style={{ marginTop: 10 }}>
        <button className="rd-btn ink" onClick={share}>{copied ? "Link copied" : "Share"}</button>
        <a className="rd-btn line" href={explorerTx(s.sig)} target="_blank" rel="noreferrer">Settlement tx ↗</a>
      </div>
      {r.market && <Link to={`/m/${r.market.id}?side=${side}&x=${r.leverage}`} className="cta2">Run it back on this market</Link>}
    </>
  );
}
