import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTrade } from "../App";
import { Avatar, Banner, Skel } from "../components/ui";
import { api } from "../lib/api";
import { who } from "../lib/format";
import { usePoll } from "../lib/hooks";
import type { Side } from "../lib/types";
import { useAuth, useRequireAuth } from "../lib/wallet";

export default function FvfPage() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const requireAuth = useRequireAuth();
  const trade = useTrade();
  const r = usePoll(`fvf:${slug}`, () => api.fvf(slug), 10000);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const f = r.data;
  const label = (s: Side) => (s === "YES" ? "Yes / Up" : "No / Down");

  async function act(fn: () => Promise<unknown>) {
    setErr(null);
    if (!(await requireAuth())) return;
    try { await fn(); void r.reload(); } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong."); }
  }
  async function back(side: Side) {
    if (!f) return;
    const m = await api.market(f.market_id).catch(() => null);
    if (m) trade({ market: m, side });
  }
  async function share() {
    const url = location.href;
    if (navigator.share) { await navigator.share({ title: "Pally challenge", text: f?.question, url }).catch(() => undefined); return; }
    await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="page2">
      {r.err && !f ? <Banner onRetry={r.reload}>{r.err}</Banner> : !f ? <Skel h={260} r={20} /> : (
        <>
          <div className="hero2">
            <div className="t3" style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase" }}>Friend vs friend · ${f.stake}</div>
            <Link to={`/m/${f.market_id}`}><h1 className="h1" style={{ margin: "6px 0 14px" }}>{f.question}</h1></Link>
            <div className="vs">
              <div className="vs-side yes"><Avatar name={who(f.creator)} size={52} /><b>{who(f.creator)}</b><span>{label(f.creator.side)}</span></div>
              <span className="vs-x">VS</span>
              <div className="vs-side no">
                {f.opponent ? <><Avatar name={who(f.opponent)} size={52} /><b>{who(f.opponent)}</b><span>{label(f.opponent.side)}{f.opponent.accepted ? "" : " · invited"}</span></>
                  : <><span className="vs-empty">?</span><b>Open seat</b><span>{label(f.creator.side === "YES" ? "NO" : "YES")}</span></>}
              </div>
            </div>
            <div className="hero2-stats"><span><b>{f.spectators.YES ?? 0}</b>backing Yes</span><span><b>{f.spectators.NO ?? 0}</b>backing No</span></div>
            {(f.status === "yes_won" || f.status === "no_won") && <div className="note" style={{ marginTop: 12, textAlign: "center", fontWeight: 800 }}>
              Settled: {f.status === "yes_won" ? "Yes / Up" : "No / Down"} won · {who((f.status === "yes_won") === (f.creator.side === "YES") ? f.creator : (f.opponent ?? f.creator))} takes it</div>}
            {f.status === "closed" && <div className="note" style={{ marginTop: 12, textAlign: "center" }}>This market settled before anyone took the other side.</div>}
          </div>
          {err && <div className="note warn">{err}</div>}
          {f.status === "open" && user?.wallet !== f.creator.wallet && (!f.opponent || f.opponent.wallet === user?.wallet) && <button className="cta" onClick={() => act(() => api.acceptFvf(slug))}>Accept: take {label(f.creator.side === "YES" ? "NO" : "YES")}</button>}
          <div className="pgrid n2" style={{ marginTop: 10 }}>
            <button className="side-btn yes" onClick={() => act(() => api.joinFvf(slug, "YES"))}><span>Back</span><b>Yes</b></button>
            <button className="side-btn no" onClick={() => act(() => api.joinFvf(slug, "NO"))}><span>Back</span><b>No</b></button>
          </div>
          <button className="cta2" style={{ marginTop: 10 }} onClick={() => back(f.creator.side)}>Trade this market</button>
          <button className="cta2" style={{ marginTop: 8 }} onClick={share}>{copied ? "Link copied" : "Share challenge link"}</button>
          <p className="t3" style={{ fontSize: 12, textAlign: "center" }}>Each side trades from their own wallet. Pally holds no stakes.</p>
        </>
      )}
    </div>
  );
}
