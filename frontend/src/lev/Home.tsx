/** Home pieces for leverage: the 3-tap onboarding card, the live activity strip, and the footer. */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { timeAgo, useNow } from "../lib/format";
import { usePoll } from "../lib/hooks";
import { useAuth } from "../lib/wallet";
import { c, explorerAddr, explorerTx, lev, money, PROGRAM_ID, type LevActivity, type LevRow } from "./api";
import { DevnetPill } from "./ui";

/** Market for the demo trade: one Pally House is quoting, with the price nearest 50¢ (widest band both ways). */
function demoMarket(book: LevRow[]): string | null {
  const house = book.filter((r) => r.maker_label && r.market?.mid != null);
  house.sort((a, b) => Math.abs(a.market!.mid! - 0.5) - Math.abs(b.market!.mid! - 0.5));
  return house[0]?.market_ledger ?? book[0]?.market_ledger ?? null;
}

export function Onboard() {
  const nav = useNavigate();
  const { wallet, connect } = useAuth();
  const st = usePoll("levstate:home", () => lev.state(), 20000);
  const bal = usePoll(`levbal:${wallet}`, () => (wallet ? lev.balance(wallet) : Promise.resolve(null)), 15000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const market = st.data ? demoMarket(st.data.book) : null;
  const go = () => market && nav(`/m/${market}?side=long&x=3&amt=5&ready=1`);
  const funded = !!bal.data && bal.data.pusdc >= 5;
  const step = !wallet ? 1 : !funded ? 2 : 3;

  async function faucet() {
    if (!wallet) return;
    setBusy(true); setErr(null);
    try { await lev.faucet(wallet); await bal.reload(); go(); }
    catch (e) {
      const m = e instanceof Error ? e.message : "Faucet failed.";
      setErr(m.startsWith("Already claimed") && bal.data && bal.data.pusdc > 0 ? null : m);
      if (bal.data && bal.data.pusdc >= 5) go();
    } finally { setBusy(false); }
  }

  return (
    <section className="onboard" aria-label="Try leverage">
      <div className="row between"><b className="ob-t">Trade World prices with up to 5x</b><DevnetPill /></div>
      <p className="ob-p">Free test dollars on Solana devnet. Three taps: connect, get test USDC, sign a Long 3x.</p>
      <ol className="ob-steps" aria-label="Steps">
        {["Connect", "Get test USDC", "Long 3x · $5"].map((t, i) => <li key={t} className={step > i + 1 ? "done" : step === i + 1 ? "on" : ""}><span>{step > i + 1 ? "✓" : i + 1}</span>{t}</li>)}
      </ol>
      {err && <div className="note warn" style={{ margin: "8px 0 0" }}>{err}</div>}
      {step === 1 && <button className="cta ob-cta" onClick={connect}>Connect <small>(email works; on devnet)</small></button>}
      {step === 2 && <button className="cta ob-cta" onClick={faucet} disabled={busy || !bal.data}>{busy ? "Sending test USDC…" : "Get test USDC"}</button>}
      {step === 3 && <button className="cta ob-cta" onClick={go} disabled={!market}>Long 3x · $5 — ready to sign</button>}
      <div className="row between" style={{ marginTop: 8, fontSize: 12 }}>
        <Link to="/how" className="ob-link">How it works</Link>
        <Link to="/lev" className="ob-link">Offer book{st.data ? ` (${st.data.book.length})` : ""}</Link>
      </div>
    </section>
  );
}

const nameOf = (label: string | null, w: string | null) => label || (w ? `${w.slice(0, 4)}…${w.slice(-4)}` : "someone");

function line(a: LevActivity): { text: string; sig: string | null } {
  const mk = a.market?.question.replace(/^Will (.+) win\?$/, "$1") ?? "a market";
  const side = `${a.maker_side === "long" ? "Long" : "Short"} ${a.leverage}x`;
  if (a.kind === "matched") return { text: `${nameOf(a.taker_label, a.taker)} faded ${nameOf(a.maker_label, a.maker)}'s ${side} · ${mk}`, sig: a.accepted_sig };
  const s = a.settlement!;
  const longWins = s.long_payout >= s.short_payout;
  const winner = (a.maker_side === "long") === longWins ? nameOf(a.maker_label, a.maker) : nameOf(a.taker_label, a.taker);
  return { text: `${winner} won ${money(Math.max(s.long_payout, s.short_payout))} · ${side} · ${mk} · settled ${c(s.price_bps)}`, sig: s.sig };
}

export function ActivityStrip() {
  const now = useNow(30000);
  const r = usePoll("levactivity", () => lev.activity().then((x) => x.activity), 10000);
  if (!r.data?.length) return null;
  return (
    <section aria-label="Live leverage activity">
      <div className="sec-h" style={{ margin: "16px 0 6px", minHeight: 0 }}><h2 style={{ fontSize: 15 }}><i className="live-dot" aria-hidden />Live on devnet</h2><Link to="/lev" className="sec-a" style={{ minHeight: 0 }}>Offer book</Link></div>
      <div className="act-strip">
        {r.data.map((a) => {
          const l = line(a);
          return (
            <div key={`${a.kind}:${a.contract}`} className={`act ${a.kind}`}>
              <Link to={`/o/${a.contract}`} className="act-t clamp2">{l.text}</Link>
              <div className="act-m"><span>{a.kind === "matched" ? "Matched" : "Settled"} · {timeAgo(a.at, now)}</span>
                {l.sig && <a href={explorerTx(l.sig)} target="_blank" rel="noreferrer" aria-label="View transaction on Solana Explorer">tx ↗</a>}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-ft">
      <Link to="/how">How leverage works</Link>
      <Link to="/lev">Offer book</Link>
      <a href={explorerAddr(PROGRAM_ID)} target="_blank" rel="noreferrer">Program ↗</a>
      <span className="t3">World markets on Solana · leverage on devnet</span>
    </footer>
  );
}
