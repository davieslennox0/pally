import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTrade } from "../App";
import { PriceButton, UpDownCard } from "../components/MarketCards";
import { IBack } from "../components/icons";
import { Banner, Sheet, Skel } from "../components/ui";
import { api } from "../lib/api";
import { cents, countdown, useNow } from "../lib/format";
import { useLivePrices, usePoll } from "../lib/hooks";
import type { Side } from "../lib/types";
import { useRequireAuth } from "../lib/wallet";

export default function MarketPage() {
  const { id = "" } = useParams();
  const now = useNow();
  const nav = useNavigate();
  const trade = useTrade();
  const live = useLivePrices();
  const requireAuth = useRequireAuth();
  const r = usePoll(`m:${id}`, () => api.market(id), 10000);
  const [fvfOpen, setFvfOpen] = useState(false);
  const [fvfSide, setFvfSide] = useState<Side>("YES");
  const [stake, setStake] = useState(5);
  const [err, setErr] = useState<string | null>(null);
  const m = r.data;

  async function challenge() {
    setErr(null);
    if (!m || !(await requireAuth())) return;
    try { const f = await api.createFvf(m.id, fvfSide, stake); nav(`/x/${f.slug}`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't create the challenge."); }
  }

  return (
    <div className="page2">
      <Link to={m?.extra.updown_asset ? "/updown" : "/"} className="back2"><IBack size={18} /> Back</Link>
      {r.err && !m ? <Banner onRetry={r.reload}>{r.err}</Banner> : !m ? <Skel h={260} r={20} /> : (
        <>
          {m.extra.updown_asset ? <UpDownCard m={m} live={live[m.extra.updown_asset]} now={now} onPick={(mm, s) => trade({ market: mm, side: s })} /> : (
            <div className="hero2">
              {m.extra.league && <div className="t3" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>{m.extra.league}</div>}
              <div className="row" style={{ gap: 12 }}>
                {m.image && <img src={m.image} alt="" width={48} height={48} className="mk-img" />}
                <h1 className="h1" style={{ margin: 0 }}>{m.question}</h1>
              </div>
              <div className="hero2-stats">
                {m.outcomes.map((o) => <span key={o.side}><b className="tnum">{cents(o.price)}</b>{o.label}</span>)}
                {m.end_date && <span><b className="tnum">{countdown(m.end_date, now)}</b>left</span>}
              </div>
              <div className="pgrid n2" style={{ marginTop: 14 }}>
                {m.outcomes.map((o) => <PriceButton key={o.side} m={m} side={o.side} size="lg" label={`Buy ${o.label}`} onPick={(mm, s) => trade({ market: mm, side: s })} />)}
              </div>
            </div>
          )}
          <button className="cta2" style={{ marginTop: 12 }} onClick={() => setFvfOpen(true)}>Challenge a friend on this</button>
          {m.extra.rules && <><h2 className="set-h">Rules</h2><p className="t2" style={{ fontSize: 14, lineHeight: 1.5 }}>{m.extra.rules}</p></>}
          <h2 className="set-h">Details</h2>
          <div className="note">
            Prices are {m.extra.price_kind === "last_traded" ? "the last traded price seen on-chain, not a live quote" : "live quotes"}.
            Settles in CASH; World pays winners automatically. Market account <span className="tnum">{m.id.slice(0, 6)}…{m.id.slice(-4)}</span>.
          </div>
          <Sheet open={fvfOpen} onClose={() => setFvfOpen(false)} title="Friend vs friend">
            <p className="t2" style={{ marginTop: 0 }}>Pick your side. Your friend gets the other one. Anyone with the link can watch and back a side.</p>
            <div className="pgrid n2">
              {m.outcomes.map((o) => <button key={o.side} className={`side-btn big ${o.side === "YES" ? "yes" : "no"} ${fvfSide === o.side ? "sel" : "dim"}`} onClick={() => setFvfSide(o.side)}><span>{o.label}</span><b className="tnum">{cents(o.price)}</b></button>)}
            </div>
            <div className="stakes">{[1, 5, 10, 25].map((s) => <button key={s} className={stake === s ? "on" : ""} onClick={() => setStake(s)}>{s} CASH</button>)}</div>
            {err && <div className="note warn">{err}</div>}
            <button className="cta" onClick={challenge}>Create challenge link</button>
          </Sheet>
        </>
      )}
    </div>
  );
}
