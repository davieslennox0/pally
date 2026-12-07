/** /lev: the offer book (every fresh offer you can fade) and your leveraged positions. Devnet, pUSDC. */
import { Link, useSearchParams } from "react-router-dom";
import { countdown, useNow } from "../lib/format";
import { usePoll } from "../lib/hooks";
import { useAuth } from "../lib/wallet";
import { c, lev, money, pnlAt, reasonText, sideOf, type LevRow } from "./api";
import { OfferRow } from "./LevPanel";
import { BandBar, DevnetPill, STAGE, useLevTx } from "./ui";

export default function LevHub() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") === "positions" ? "positions" : "book";
  const { wallet } = useAuth();
  const who = sp.get("w") || wallet;
  return (
    <div className="page2">
      <div className="row between" style={{ marginTop: 8 }}><h1 className="h1" style={{ margin: 0 }}>Leverage</h1><DevnetPill /></div>
      <p className="t3" style={{ fontSize: 13, margin: "4px 0 0" }}>Up to 5x on World prices, one person against another, fully collateralised. <Link to="/how" className="link2">How it works</Link></p>
      <div className="seg-sm" role="tablist" aria-label="View" style={{ marginTop: 12 }}>
        <button role="tab" aria-selected={tab === "book"} className={tab === "book" ? "on" : ""} onClick={() => setSp({})}>Offer book</button>
        <button role="tab" aria-selected={tab === "positions"} className={tab === "positions" ? "on" : ""} onClick={() => setSp({ tab: "positions", ...(sp.get("w") ? { w: sp.get("w")! } : {}) })}>Positions</button>
      </div>
      {tab === "book" ? <Book /> : who ? <LevPositions wallet={who} /> : <div className="empty2">Connect to see your positions.</div>}
    </div>
  );
}

function Book() {
  const st = usePoll("levbook:all", () => lev.state(), 8000);
  if (st.err && !st.data) return <div className="note warn">{st.err}</div>;
  if (!st.data) return <div className="empty2">Loading…</div>;
  const groups = new Map<string, LevRow[]>();
  for (const r of st.data.book) (groups.get(r.market_ledger) ?? groups.set(r.market_ledger, []).get(r.market_ledger)!).push(r);
  if (!groups.size) return <div className="empty2">No open offers right now. <Link to="/markets" className="link2">Open one on any market</Link></div>;
  return (
    <>
      <p className="t3" style={{ fontSize: 12, margin: "10px 0 0" }}>Offers whose price has moved too far from the live price are hidden.</p>
      {[...groups.values()].map((rows) => {
        const mk = rows[0].market;
        return (
          <section key={rows[0].market_ledger} style={{ marginTop: 14 }}>
            <Link to={`/m/${rows[0].market_ledger}`} className="book-h">
              {mk?.image && <img src={mk.image} alt="" width={22} height={22} loading="lazy" />}
              <span className="ellip">{mk?.question ?? rows[0].market_ledger}</span>
              <span className="t3 tnum" style={{ marginLeft: "auto", fontSize: 12 }}>{mk?.mid != null ? `${Math.round(mk.mid * 100)}¢` : ""}</span>
            </Link>
            <div className="list">{rows.map((r) => <OfferRow key={r.contract} r={r} onDone={st.reload} />)}</div>
          </section>
        );
      })}
    </>
  );
}

export function LevPositions({ wallet, compact }: { wallet: string; compact?: boolean }) {
  const r = usePoll(`levpos:${wallet}`, () => lev.positions(wallet).then((x) => x.positions), 10000);
  const ps = r.data ?? [];
  return (
    <section aria-label="Leverage positions" style={{ marginTop: compact ? 0 : 14 }}>
      {compact && <div className="sec-h"><h2>Leverage</h2><DevnetPill /></div>}
      {!r.data ? <div className="empty2">Loading…</div> : !ps.length
        ? <div className="empty2">No leveraged positions yet. <Link to="/" className="link2">Pick a market</Link> to go long or short, or fade an offer there.</div>
        : <div className="col" style={{ gap: 10 }}>{ps.map((p) => <PositionCard key={p.contract} r={p} wallet={wallet} onDone={r.reload} />)}</div>}
    </section>
  );
}

function PositionCard({ r, wallet, onDone }: { r: LevRow; wallet: string; onDone: () => void }) {
  const now = useNow(1000);
  const { wallet: me } = useAuth();
  const side = sideOf(r, wallet) ?? r.maker_side;
  const margin = wallet === r.maker ? r.maker_margin : r.taker_margin;
  const mark = r.mark_bps ?? (r.market?.mid != null ? Math.round(r.market.mid * 10000) : null);
  const s = r.settlement;
  const payout = s ? (side === "long" ? s.long_payout : s.short_payout) : null;
  const pnl = s ? payout! - margin : r.state === "matched" && mark != null ? pnlAt(r, side, mark) : null;
  const cancel = useLevTx();
  const vs = r.state === "open" ? "waiting for a fader" : wallet === r.maker ? `vs ${r.taker_label || (r.taker ? `${r.taker.slice(0, 4)}…` : "")}` : `vs ${r.maker_label || `${r.maker.slice(0, 4)}…`}`;
  return (
    <article className="rd-card pos">
      <div className="row between" style={{ gap: 8 }}>
        <span className={`tag ${side === "long" ? "yes" : "no"}`}>{side} {r.leverage}x</span>
        <span className={`state st-${r.state}`}>{r.state === "open" ? "Open offer" : r.state === "matched" ? "Live" : r.state === "settled" ? "Settled" : "Cancelled"}</span>
      </div>
      <Link to={`/o/${r.contract}`} className="mrow-q clamp2" style={{ display: "block", margin: "6px 0 2px" }}>{r.market?.question ?? r.market_ledger}</Link>
      <div className="t3" style={{ fontSize: 12 }}>{money(margin)} margin · {vs}</div>
      <BandBar r={r} side={side} mark={s ? s.price_bps : mark} />
      <div className="row between tnum" style={{ marginTop: 6, fontSize: 13 }}>
        {s ? <span>Paid {money(payout!)} · {reasonText(s.reason)} at {c(s.price_bps)}</span>
          : r.state === "open" ? <span className="t3">Offer expires in {countdown(new Date(r.offer_expiry_ts * 1000).toISOString(), now)}</span>
            : <span className="t3">Settles at {c(r.lower_bps)} or {c(r.upper_bps)}</span>}
        {pnl != null && <b className={pnl >= 0 ? "gain" : "loss"}>{pnl >= 0 ? "+" : "−"}${Math.abs(pnl).toFixed(2)}</b>}
      </div>
      {r.state === "open" && me === r.maker && (
        <button className="rd-btn line" style={{ width: "100%", marginTop: 8, minHeight: 38 }} disabled={cancel.busy}
          onClick={async () => { if (await cancel.run((w) => lev.cancel(w, r.contract))) onDone(); }}>{cancel.busy ? STAGE[cancel.stage] : "Cancel offer (refund)"}</button>
      )}
      {cancel.err && <div className="note warn">{cancel.err}</div>}
    </article>
  );
}
