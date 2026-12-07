/** Top of /app: featured leverage markets (live YES price, open interest, Long / Short), plus the post-login tutorial. */
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sheet } from "../components/ui";
import { usePoll } from "../lib/hooks";
import { useAuth } from "../lib/wallet";
import { lev, money, type LevMarket } from "./api";
import { DevnetPill } from "./ui";

export function LevStrip() {
  const nav = useNavigate();
  const st = usePoll("levstate:strip", () => lev.state(), 20000);
  const stats = usePoll("levstats", () => lev.stats(), 30000);
  const seen = new Set<string>();
  const markets: LevMarket[] = [];
  for (const r of st.data?.book ?? []) {
    if (r.market && r.market.mid != null && !seen.has(r.market.id)) { seen.add(r.market.id); markets.push(r.market); }
  }
  if (!st.data) return <div className="lev-strip-skel" aria-hidden />;
  if (!markets.length) return null;
  return (
    <section aria-label="Leverage markets">
      <div className="sec-h" style={{ margin: "14px 0 6px", minHeight: 0 }}>
        <h2 style={{ fontSize: 16 }}>Go 2–5x on any market</h2>
        <DevnetPill />
      </div>
      <div className="lev-strip">
        {markets.slice(0, 10).map((m) => {
          const oi = stats.data?.oi[m.id] ?? 0;
          return (
            <article key={m.id} className="lev-card">
              <Link to={`/m/${m.id}`} className="lc-top">
                {m.image && <img src={m.image} alt="" width={28} height={28} loading="lazy" />}
                <span className="lc-q clamp2">{m.question}</span>
              </Link>
              <div className="lc-meta tnum"><b>{Math.round((m.mid ?? 0) * 1000) / 10}¢</b><span>{m.yes_label}</span><span className="t3">{oi ? `OI ${money(oi)}` : "No OI yet"}</span></div>
              <div className="lc-btns">
                <button className="rd-btn yes" onClick={() => nav(`/m/${m.id}?side=long`)}>Long</button>
                <button className="rd-btn no" onClick={() => nav(`/m/${m.id}?side=short`)}>Short</button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const TUT = (w: string) => `pally_tutorial_done:${w}`;

/** One-time tutorial right after login: get test USDC, then a pre-filled Long 3x $5. Ends when done or skipped. */
export function Tutorial() {
  const { wallet } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setOpen(!!wallet && localStorage.getItem(TUT(wallet)) !== "1"); }, [wallet]);
  const bal = usePoll(`levbal:${open ? wallet : ""}`, () => (open && wallet ? lev.balance(wallet) : Promise.resolve(null)), 0);
  const st = usePoll(`levstate:tut:${open}`, () => (open ? lev.state() : Promise.resolve(null)), 0);
  if (!open || !wallet) return null;
  const funded = !!bal.data && bal.data.pusdc >= 5;
  const finish = () => { localStorage.setItem(TUT(wallet), "1"); setOpen(false); };
  const market = (() => {
    const xs = (st.data?.book ?? []).filter((r) => r.maker_label && r.market?.mid != null);
    xs.sort((a, b) => Math.abs(a.market!.mid! - 0.5) - Math.abs(b.market!.mid! - 0.5));
    return xs[0]?.market_ledger ?? null;
  })();
  async function faucet() {
    setBusy(true); setErr(null);
    try { await lev.faucet(wallet!); await bal.reload(); }
    catch (e) { const m = e instanceof Error ? e.message : "Faucet failed."; setErr(m); await bal.reload(); }
    finally { setBusy(false); }
  }
  return (
    <Sheet open onClose={finish} title="Your first leveraged trade">
      <div className="row between" style={{ marginBottom: 6 }}><span className="t3" style={{ fontSize: 13 }}>Two steps, free test dollars.</span><DevnetPill /></div>
      <ol className="tut">
        <li className={funded ? "done" : "on"}>
          <b>Get test USDC</b><span>100 pUSDC and a little devnet SOL, sent to your wallet.</span>
          {!funded && <button className="cta" onClick={faucet} disabled={busy || !bal.data}>{busy ? "Sending…" : "Get test USDC"}</button>}
        </li>
        <li className={funded ? "on" : ""}>
          <b>Long 3x · $5</b><span>Opens at the live price on a market Pally House is quoting. You'll sign once.</span>
          {funded && <button className="cta" disabled={!market} onClick={() => { finish(); nav(`/m/${market}?side=long&x=3&amt=5&ready=1`); }}>Open Long 3x · $5</button>}
        </li>
      </ol>
      {err && <div className="note warn">{err}</div>}
      <div className="row between" style={{ marginTop: 10, fontSize: 13 }}>
        <Link to="/how" className="link2" onClick={finish}>How it works</Link>
        <button className="link2" onClick={finish}>Skip</button>
      </div>
    </Sheet>
  );
}
