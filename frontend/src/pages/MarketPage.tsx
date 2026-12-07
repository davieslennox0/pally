/** Market detail = Versus arena. Split hero (widths ∝ price), Buy Yes / Buy No, Challenge a friend. Up/Down markets get the live card. */
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LevPanel } from "../lev/LevPanel";
import { MainnetPill } from "../lev/ui";
import { useTrade } from "../App";
import { UpDownCard } from "../components/MarketCards";
import { IBack, IClock, ISwords } from "../components/icons";
import { api } from "../lib/api";
import { countdown, pct, useNow, who } from "../lib/format";
import { validPrice } from "../lib/prefs";
import { useLivePrices, usePoll } from "../lib/hooks";
import type { Market, Side } from "../lib/types";
import { useAuth, useRequireAuth } from "../lib/wallet";

export default function MarketPage() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const now = useNow();
  const trade = useTrade();
  const live = useLivePrices();
  const r = usePoll(`m:${id}`, () => api.market(id), 10000);
  const [sp, setSp] = useSearchParams();
  const m = r.data;
  const back = <button className="rd-btn line" onClick={() => (history.length > 1 ? nav(-1) : nav("/"))} style={{ marginBottom: 8 }}><IBack size={18} />Back</button>;
  if (r.err && !m) return <div className="rd-page">{back}<div className="rd-err">{r.err}</div></div>;
  if (!m) return <div className="rd-page">{back}<div className="rd-skel" style={{ height: 60, marginBottom: 10 }} /><div className="rd-skel" style={{ height: 170 }} /></div>;

  const [a, b] = m.outcomes;
  const pa = a.price ?? 0.5, pb = b.price ?? 1 - pa;
  const split = Math.min(80, Math.max(20, Math.round((pa / (pa + pb || 1)) * 100)));
  const open = (side: Side) => trade({ market: m, side });
  const levOk = !m.extra.updown_asset && m.accepting_orders;          // leverage needs a live mid and a later close
  const tab = levOk && sp.get("tab") !== "spot" ? "lev" : "spot";
  const setTab = (t: "lev" | "spot") => { const n = new URLSearchParams(sp); if (t === "spot") n.set("tab", "spot"); else n.delete("tab"); setSp(n, { replace: true }); };

  return (
    <div className="rd-page" style={{ paddingBottom: 32 }}>
      {back}
      {(m.extra.league || m.event_title) && <div className="t3" style={{ fontSize: 12, fontWeight: 700 }}>{[m.extra.league, m.event_title && m.event_title !== m.question ? m.event_title : null].filter(Boolean).join(" · ")}</div>}
      <h1 className="rd-h" style={{ fontSize: 24, lineHeight: 1.15, margin: "4px 0 6px" }}>{m.question}</h1>
      <div className="row t3" style={{ gap: 12, flexWrap: "wrap", fontSize: 12 }}>
        <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><IClock size={14} />{m.end_date ? countdown(m.end_date, now) : "open"}</span>
        <span>{!validPrice(a.price) ? "No offers yet" : m.extra.price_kind === "quote" ? "Live price" : "Last traded on-chain"}</span>
        {m.volume >= 1000 ? <span>${Math.round(m.volume).toLocaleString()} traded</span> : null}
      </div>

      {levOk && (
        <div className="mkt-tabs" role="tablist" aria-label="Trade type">
          <button role="tab" aria-selected={tab === "lev"} className={tab === "lev" ? "on" : ""} onClick={() => setTab("lev")}>Leverage <span className="net-dot dev">devnet</span></button>
          <button role="tab" aria-selected={tab === "spot"} className={tab === "spot" ? "on" : ""} onClick={() => setTab("spot")}>Spot <span className="net-dot main">mainnet</span></button>
        </div>
      )}

      {tab === "lev" ? <div style={{ marginTop: 12 }}><LevPanel m={m} /></div> : <>
      <div className="row between" style={{ marginTop: 12 }}><b style={{ fontSize: 15 }}>Spot</b><MainnetPill /></div>
      {m.extra.updown_asset ? (
        <div style={{ marginTop: 12 }}><UpDownCard m={m} live={live[m.extra.updown_asset]} now={now} onPick={(_, s) => open(s)} /></div>
      ) : (
        <>
          <div className="rd-versus" style={{ ["--split" as string]: `${split}%` }} aria-label={`${a.label} ${pct(a.price)} versus ${b.label} ${pct(b.price)}`}>
            <div className="a" style={{ flexBasis: `${split}%` }}><span className="nm">{a.label}</span><span className="pr tnum">{pct(a.price)}</span></div>
            <div className="b" style={{ flexBasis: `${100 - split}%` }}><span className="nm">{b.label}</span><span className="pr tnum">{pct(b.price)}</span></div>
            <span className="vsb" aria-hidden>VS</span>
          </div>
          <div className="rd-sides">
            <button className="rd-btn yes" style={{ minHeight: 52 }} disabled={!m.accepting_orders} onClick={() => open("YES")}>Buy {a.label} · {pct(a.price)}</button>
            <button className="rd-btn no" style={{ minHeight: 52 }} disabled={!m.accepting_orders} onClick={() => open("NO")}>Buy {b.label} · {pct(b.price)}</button>
          </div>
        </>
      )}

      <div style={{ height: 12 }} />
      <Challenge m={m} />
      </>}

      {m.extra.rules && <><h2 className="set-h">Rules</h2><p className="t2" style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>{m.extra.rules}</p></>}
      <div className="t3" style={{ fontSize: 12, marginTop: 14 }}>{tab === "lev"
        ? "Prices from World on Solana. Leverage runs on Solana devnet with pUSDC test dollars; your margin sits in the program's vault until the contract settles."
        : "Market by World on Solana. Prices are live quotes. Pay in USDC. Winnings settle in CASH, World's dollar stablecoin (1 CASH = $1), paid automatically."}</div>
    </div>
  );
}

/** Challenge a friend: pick a side and stake, optionally name someone you follow, share the link. */
function Challenge({ m }: { m: Market }) {
  const nav = useNavigate();
  const { signedIn } = useAuth();
  const requireAuth = useRequireAuth();
  const [side, setSide] = useState<Side>("YES");
  const [stake, setStake] = useState(10);
  const [opp, setOpp] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const following = usePoll(`following:${signedIn}`, () => (signedIn ? api.following().then((x) => x.users) : Promise.resolve([])));
  useEffect(() => setErr(null), [side, stake, opp]);

  async function send() {
    if (!(await requireAuth())) return;
    setBusy(true); setErr(null);
    try { const f = await api.createFvf(m.id, side, stake, opp || undefined); nav(`/x/${f.slug}`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't create the challenge."); }
    finally { setBusy(false); }
  }

  return (
    <section className="rd-card" style={{ padding: 16 }} aria-label="Challenge a friend">
      <div className="row" style={{ gap: 8 }}><ISwords size={20} /><b>Challenge a friend</b></div>
      <p className="t3" style={{ margin: "6px 0 10px", fontSize: 13 }}>Take a side on “{m.question}” and dare a friend to take the other.</p>
      <div className="row" style={{ gap: 6, marginBottom: 10 }} role="radiogroup" aria-label="Your side">
        {m.outcomes.map((o) => <button key={o.side} role="radio" aria-checked={side === o.side} className={`rd-chip ${side === o.side ? "on" : ""}`} onClick={() => setSide(o.side)}>{o.label}</button>)}
        <span style={{ flex: 1 }} />
        {[5, 10, 25].map((v) => <button key={v} role="radio" aria-checked={stake === v} className={`rd-chip ${stake === v ? "on" : ""}`} onClick={() => setStake(v)}>${v}</button>)}
      </div>
      <label className="col" style={{ gap: 6 }}>
        <span className="t3" style={{ fontWeight: 700, fontSize: 12 }}>Opponent</span>
        <select className="inp" value={opp} onChange={(e) => setOpp(e.target.value)}>
          <option value="">Anyone with the link</option>
          {(following.data ?? []).map((u) => <option key={u.wallet} value={u.handle || u.wallet}>{who(u)}</option>)}
        </select>
      </label>
      {err && <div className="note warn">{err}</div>}
      <button className="rd-btn ink" style={{ width: "100%", marginTop: 12 }} disabled={busy} onClick={send}>{busy ? "Creating…" : "Send challenge"}</button>
      <div className="t3" style={{ fontSize: 12, marginTop: 8 }}>Each side trades its stake from their own wallet. Pally holds no funds.</div>
    </section>
  );
}
