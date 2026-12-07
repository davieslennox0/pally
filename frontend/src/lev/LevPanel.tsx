/** Leverage on a World market (devnet, pUSDC): open a Long/Short offer at the live mid, or fade someone's offer. */
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { usePoll } from "../lib/hooks";
import type { Market } from "../lib/types";
import { useAuth } from "../lib/wallet";
import { c, explorerTx, lev, money, otherSide, preview, type LevRow, type LevSide } from "./api";
import { BandBar, DevnetPill, STAGE, useLevTx } from "./ui";

const LEVS = [2, 3, 4, 5];
const MARGINS = [5, 10, 20];

export const midOf = (m: Market): number | null => {
  const e = m.extra as { yes_bid?: number | null; yes_ask?: number | null };
  if (e.yes_bid != null && e.yes_ask != null) return Math.round(((e.yes_bid + e.yes_ask) / 2) * 10000);
  return m.outcomes[0]?.price != null ? Math.round(m.outcomes[0].price * 10000) : null;
};

export function LevPanel({ m }: { m: Market }) {
  const [sp] = useSearchParams();
  const { wallet, connect } = useAuth();
  const [side, setSide] = useState<LevSide>(sp.get("side") === "short" ? "short" : "long");
  const [x, setX] = useState(() => (LEVS.includes(Number(sp.get("x"))) ? Number(sp.get("x")) : 3));
  const [amt, setAmt] = useState(() => (MARGINS.includes(Number(sp.get("amt"))) ? Number(sp.get("amt")) : 5));
  const ready = sp.get("ready") === "1";
  const mid = midOf(m);
  const pv = mid != null ? preview(side, mid, x, amt) : null;
  const bal = usePoll(`levbal:${wallet}`, () => (wallet ? lev.balance(wallet) : Promise.resolve(null)), 15000);
  const tx = useLevTx();
  const [done, setDone] = useState<{ sig: string; contract: string } | null>(null);
  const [fauceting, setFauceting] = useState(false);
  const [fErr, setFErr] = useState<string | null>(null);
  useEffect(() => { setDone(null); tx.setErr(null); }, [side, x, amt]); // eslint-disable-line react-hooks/exhaustive-deps
  const low = wallet && bal.data && bal.data.pusdc < amt;
  const yes = (m.outcomes[0]?.label || "Yes");

  async function faucet() {
    if (!wallet) { connect(); return; }
    setFauceting(true); setFErr(null);
    try { await lev.faucet(wallet); await bal.reload(); } catch (e) { setFErr(e instanceof Error ? e.message : "Faucet failed."); }
    finally { setFauceting(false); }
  }
  async function open() {
    let contract = "";
    const sig = await tx.run(async (w) => { const r = await lev.create({ wallet: w, market: m.id, side, leverage: x, margin: amt }); contract = r.contract; return r; });
    if (sig) { setDone({ sig, contract }); void bal.reload(); }
  }

  return (
    <section className={`rd-card lev ${ready ? "ready" : ""}`} aria-label="Leverage">
      <div className="row between"><b style={{ fontSize: 16 }}>Leverage</b><DevnetPill /></div>
      <p className="t3" style={{ margin: "4px 0 10px", fontSize: 13 }}>
        {side === "long" ? `Long = you think the price of “${yes}” rises from ${c(mid)}.` : `Short = you think the price of “${yes}” falls from ${c(mid)}.`} Someone takes the other side.
      </p>
      <div className="seg-side" role="radiogroup" aria-label="Side">
        {(["long", "short"] as const).map((s) => <button key={s} role="radio" aria-checked={side === s} className={`${s} ${side === s ? "on" : ""}`} onClick={() => setSide(s)}>{s === "long" ? "Long" : "Short"}</button>)}
      </div>
      <div className="row between" style={{ marginTop: 10, gap: 6 }}>
        <div className="row" style={{ gap: 6 }} role="radiogroup" aria-label="Leverage">{LEVS.map((v) => <button key={v} role="radio" aria-checked={x === v} className={`rd-chip ${x === v ? "on" : ""}`} onClick={() => setX(v)}>{v}x</button>)}</div>
        <div className="row" style={{ gap: 6 }} role="radiogroup" aria-label="Margin">{MARGINS.map((v) => <button key={v} role="radio" aria-checked={amt === v} className={`rd-chip ${amt === v ? "on" : ""}`} onClick={() => setAmt(v)}>${v}</button>)}</div>
      </div>
      {pv && mid != null ? (
        <>
          <div className="lev-stats tnum">
            <div><small>Entry (live)</small><b>{c(mid)}</b></div>
            <div><small>Win up to</small><b className="gain">+{money(pv.win)}</b></div>
            <div><small>Risk</small><b className="loss">−{money(pv.lose)}</b></div>
          </div>
          <BandBar r={{ lower_bps: pv.lower, upper_bps: pv.upper, entry_bps: mid }} side={side} />
          <p className="t3" style={{ fontSize: 12, margin: "6px 0 0" }}>Settles when the price touches {c(pv.lower)} or {c(pv.upper)}, when the market resolves, or at expiry.</p>
        </>
      ) : <div className="note">No live price for this market right now.</div>}

      {wallet && <div className="row between t3" style={{ fontSize: 12, marginTop: 10 }}>
        <span>Balance: <b className="tnum" style={{ color: "var(--text)" }}>{bal.data ? `${bal.data.pusdc.toFixed(2)} pUSDC` : "—"}</b></span>
        {low && <button className="link2" onClick={faucet} disabled={fauceting}>{fauceting ? "Sending…" : "Get test USDC"}</button>}
      </div>}
      {fErr && <div className="note warn">{fErr}</div>}
      {tx.err && <div className="note warn">{tx.err}</div>}
      {done ? (
        <div className="note ok">
          Offer live at {c(mid)}. Waiting for someone to fade you. Pally House usually takes it within 30 seconds.{" "}
          <a className="link2" href={explorerTx(done.sig)} target="_blank" rel="noreferrer">View tx</a> · <Link className="link2" to={`/o/${done.contract}`}>Track it</Link>
        </div>
      ) : (
        <button className="cta" style={{ marginTop: 12 }} disabled={tx.busy || mid == null || !m.accepting_orders || !!low || fauceting} onClick={!wallet ? connect : open}>
          {!wallet ? "Connect to trade" : tx.busy ? STAGE[tx.stage] : `${side === "long" ? "Long" : "Short"} ${x}x · $${amt}${ready ? " — sign" : ""}`}
        </button>
      )}
      <MarketBook m={m} />
    </section>
  );
}

function MarketBook({ m }: { m: Market }) {
  const st = usePoll(`levbook:${m.id}`, () => lev.state(m.id), 8000);
  const book = (st.data?.book ?? []).slice().sort((a, b) => Number(!!b.maker_label) - Number(!!a.maker_label));
  if (!st.data) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="row between"><b style={{ fontSize: 14 }}>Offers to fade</b><Link to="/lev" className="link2" style={{ fontSize: 13 }}>All offers</Link></div>
      {!book.length ? <div className="t3" style={{ fontSize: 13, marginTop: 6 }}>No open offers on this market yet. Make the first one.</div>
        : <div className="list" style={{ marginTop: 8 }}>{book.slice(0, 6).map((r) => <OfferRow key={r.contract} r={r} onDone={st.reload} />)}</div>}
    </div>
  );
}

/** One offer: who, side, size, entry; Fade = take the other side. */
export function OfferRow({ r, onDone, showMarket }: { r: LevRow; onDone?: () => void; showMarket?: boolean }) {
  const { wallet } = useAuth();
  const tx = useLevTx();
  const [sig, setSig] = useState<string | null>(null);
  const stale = r.stale || tx.err === "Price moved — offer stale.";
  const mine = wallet === r.maker;
  const you = otherSide(r.maker_side);
  const by = r.maker_label || `${r.maker.slice(0, 4)}…${r.maker.slice(-4)}`;
  const label = useMemo(() => (r.maker_side === "long" ? "Long" : "Short"), [r.maker_side]);
  async function fade() {
    const s = await tx.run((w) => lev.accept(w, r.contract));
    if (s) { setSig(s); onDone?.(); }
  }
  return (
    <div className="mrow offer">
      <div className="mrow-l">
        <span className="mrow-meta">{r.maker_label ? <b className="house">{by}</b> : by} · {label} {r.leverage}x · {money(r.maker_margin)} at {c(r.entry_bps)}</span>
        {showMarket && r.market && <Link to={`/m/${r.market_ledger}`} className="mrow-q clamp2">{r.market.question}</Link>}
        <span className="t3" style={{ fontSize: 12 }}>Fade = you go {you === "long" ? "Long" : "Short"}: risk {money(r.taker_margin)} to win {money(r.maker_margin)}</span>
        {tx.err && !stale && <span className="loss" style={{ fontSize: 12 }}>{tx.err}</span>}
      </div>
      {sig ? <a className="rd-btn line" style={{ minHeight: 38 }} href={explorerTx(sig)} target="_blank" rel="noreferrer">Faded ↗</a>
        : mine ? <span className="t3" style={{ fontSize: 12 }}>Your offer</span>
          : <button className="rd-btn ink fade-btn" style={{ minHeight: 38 }} disabled={stale || tx.busy || !r.fadeable} onClick={fade}>
            {stale ? "Price moved — offer stale" : tx.busy ? STAGE[tx.stage] : "Fade"}</button>}
    </div>
  );
}
