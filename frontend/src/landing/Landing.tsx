/** "/" — the landing page. Static content plus one small stats fetch; no wallet code. "Launch app" goes to /app. */
import { useEffect, useState } from "react";
import "./landing.css";

const PROGRAM_ID = "3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV";
const EXPLORER = `https://explorer.solana.com/address/${PROGRAM_ID}?cluster=devnet`;

interface Stats { open_contracts: number; open_offers: number; locked: number; markets_live: number; settled: number }

function useStats() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { fetch("/api/devnet/stats").then((r) => (r.ok ? r.json() : null)).then(setS).catch(() => undefined); }, []);
  return s;
}

/** lower — entry — upper, with an optional settle marker. */
function Band({ lower = "40¢", entry = "60¢", upper = "80¢", mark }: { lower?: string; entry?: string; upper?: string; mark?: number }) {
  return (
    <svg className="band-svg" viewBox="0 0 320 64" role="img" aria-label={`Band from ${lower} to ${upper}, entry ${entry}`}>
      <rect x="10" y="22" width="300" height="12" rx="6" className="b-track" />
      <rect x="160" y="22" width="150" height="12" rx="6" className="b-long" />
      <rect x="10" y="22" width="150" height="12" rx="6" className="b-short" />
      <line x1="160" y1="14" x2="160" y2="42" className="b-entry" />
      {mark != null && <circle cx={10 + mark * 300} cy="28" r="8" className="b-mark" />}
      <text x="10" y="60" className="b-lbl">{lower}</text>
      <text x="160" y="60" textAnchor="middle" className="b-lbl">entry {entry}</text>
      <text x="310" y="60" textAnchor="end" className="b-lbl">{upper}</text>
    </svg>
  );
}

const STEPS = [
  { t: "Pick a side", b: "Long if you think a World market's YES price goes up, Short if you think it goes down. 2x to 5x, $5 to $20. Your entry is the live price." },
  { t: "Your band", b: "Leverage sets a band around your entry: at 3x from 60¢ it's 40¢ to 80¢. Inside it you gain or lose 3x the move." },
  { t: "Someone fades you", b: "A friend, anyone, or Pally House takes the other side. Both stakes lock in one on-chain vault." },
  { t: "Edge or result settles it", b: "Touch an edge, the market resolves, or time runs out, and the vault pays both sides. No liquidation engine, no bad debt." },
];

const EXAMPLE = [
  { at: "Price hits 80¢", mark: 1, you: "+$10", them: "−$10", note: "Upper edge: you take the $20 vault." },
  { at: "Price hits 40¢", mark: 0, you: "−$10", them: "+$10", note: "Lower edge: your friend takes it." },
  { at: "Resolves YES", mark: 1, you: "+$10", them: "−$10", note: "100¢ is past your edge, so you're paid at the cap." },
  { at: "Both close at 70¢", mark: 0.75, you: "+$5", them: "−$5", note: "Mutual close: $15 to you, $5 to them." },
];

const FAQ = [
  ["What's a band?", "The price range your position lives in. Leverage sets its width: higher leverage, narrower band. Touch either edge and the contract settles, so the winner takes the whole vault and no one owes more."],
  ["What if the market resolves?", "The contract settles at 100¢ (YES) or 0¢ (NO), capped at your band. If you were long and it resolved YES, you're paid as if the price hit your upper edge."],
  ["Can I lose more than my margin?", "No. Both sides lock their maximum loss up front. The worst case is losing what you put in."],
  ["Who's Pally House?", "A bot run by Pally with its own test money. It quotes Long and Short on popular markets and fades offers after 10 to 30 seconds, so there's always someone on the other side and friends get first chance."],
  ["Why devnet?", "The leverage program isn't audited yet. It runs on Solana devnet with test dollars until an audit is done, then on mainnet with caps."],
  ["What's pUSDC?", "Pally USDC: a free test dollar on devnet with no value. The app gives you 100 pUSDC and a little devnet SOL in one tap."],
  ["What are the fees?", "None right now. You only pay Solana network fees, and on devnet we send you the SOL for those."],
  ["Is spot trading real?", "Yes. Buying YES/NO on World markets uses real USDC on Solana mainnet. Leverage is the devnet part."],
];

export default function Landing() {
  const s = useStats();
  useEffect(() => { document.title = "Pally — leverage on prediction markets"; }, []);
  return (
    <div className="ld">
      <header className="ld-hdr">
        <a href="/" className="ld-mark" aria-label="Pally">pally<i>.</i></a>
        <span className="ld-hdr-r">
          <ThemeToggle />
          <a href="/app" className="ld-btn sm">Launch app</a>
        </span>
      </header>

      <main>
        <section className="ld-hero">
          <span className="ld-pill">Devnet beta · free test dollars</span>
          <h1>Leverage on prediction markets.</h1>
          <p>Go 2–5x long or short any World market on Solana — or fade your friends.</p>
          <div className="ld-ctas">
            <a href="/app" className="ld-btn">Launch app</a>
            <a href="#how" className="ld-btn ghost">How it works</a>
          </div>
          <dl className="ld-stats" aria-label="Live numbers">
            <div><dt>Open contracts</dt><dd>{s ? s.open_contracts : "—"}</dd></div>
            <div><dt>Total locked</dt><dd>{s ? `$${Math.round(s.locked).toLocaleString()}` : "—"}</dd></div>
            <div><dt>Markets live</dt><dd>{s ? s.markets_live.toLocaleString() : "—"}</dd></div>
          </dl>
          <small className="ld-note">Locked in pUSDC on devnet. Markets from World.</small>
        </section>

        <section className="ld-sec">
          <h2>The problem</h2>
          <div className="ld-two">
            <article className="ld-card"><b>Prediction markets have no leverage.</b><p>You can be very sure and still only make 1x. A 60¢ to 70¢ move is a 16% gain at best.</p></article>
            <article className="ld-card"><b>Usual perps need a house.</b><p>Someone has to run liquidations and absorb the losses when they fail. Gaps and thin books leave bad debt.</p></article>
          </div>
        </section>

        <section className="ld-sec" id="how">
          <h2>How it works</h2>
          <Band />
          <ol className="ld-steps">{STEPS.map((x, i) => <li key={x.t}><span>{i + 1}</span><div><b>{x.t}</b><p>{x.b}</p></div></li>)}</ol>
        </section>

        <section className="ld-sec">
          <h2>Worked example</h2>
          <p className="ld-lead">YES is at 60¢. You go <b>long 3x with $10</b>. Your band is <b>40¢–80¢</b>. A friend fades you with $10, so $20 sits in the vault.</p>
          <div className="ld-ex">{EXAMPLE.map((e) => (
            <article key={e.at} className="ld-card ex">
              <div className="ex-h"><b>{e.at}</b><span className={e.you.startsWith("+") ? "up" : "down"}>{e.you}</span></div>
              <Band mark={e.mark} />
              <p>{e.note} Friend: {e.them}.</p>
            </article>
          ))}</div>
        </section>

        <section className="ld-sec">
          <h2>Better with friends</h2>
          <ul className="ld-grid">
            <li><b>Calls</b><p>Post your pick on any market. It lands in your friends' feed.</p></li>
            <li><b>Copy</b><p>Ride a friend's call in one tap.</p></li>
            <li><b>Fade</b><p>Think they're wrong? Take the other side of their offer.</p></li>
            <li><b>Friend vs friend</b><p>Send a challenge link. First to accept is your opponent.</p></li>
            <li><b>Leaderboard</b><p>Profit and hit rate, so the bragging comes with receipts.</p></li>
          </ul>
        </section>

        <section className="ld-sec">
          <h2>Safety & trust</h2>
          <ul className="ld-list">
            <li><b>Fully collateralised.</b> Both sides lock their maximum loss up front, in one program vault.</li>
            <li><b>Max loss = your margin.</b> No margin calls, no liquidation engine, <b>no bad debt</b>.</li>
            <li><b>Caps.</b> $20 per position and a total cap while in beta.</li>
            <li><b>Pause switch.</b> Pally can stop new offers. Settling and refunds always keep working.</li>
            <li><b>Keeper reports price.</b> A Pally keeper reports World's price. The program checks it fits the settle reason, but can't prove the number. On-chain resolution checks are next.</li>
            <li><b>Unaudited, devnet only.</b> Test dollars, no real money, until an audit.</li>
          </ul>
          <div className="ld-links">
            <a href={EXPLORER} target="_blank" rel="noreferrer">Program {PROGRAM_ID.slice(0, 6)}…{PROGRAM_ID.slice(-4)} ↗</a>
            <span title="The repository goes public after the hackathon">GitHub (coming soon)</span>
            <a href="/app/how">Full trust notes</a>
          </div>
        </section>

        <section className="ld-sec">
          <h2>Why Solana, built on World</h2>
          <div className="ld-two">
            <article className="ld-card"><b>Solana</b><p>Settlement in about a second for a fraction of a cent, so small positions and band-edge payouts make sense.</p></article>
            <article className="ld-card"><b>World</b><p>Real markets and live prices from World on Solana: sports, politics, crypto and culture. Pally adds leverage and friends on top.</p></article>
          </div>
        </section>

        <section className="ld-sec">
          <h2>Roadmap</h2>
          <ol className="ld-road">
            <li><b>On-chain resolution check</b><span>Read World's result on-chain, so resolutions don't rely on the keeper.</span></li>
            <li><b>Audit</b><span>Independent review of the leverage program.</span></li>
            <li><b>Mainnet with caps</b><span>Real USDC, small limits at first.</span></li>
            <li><b>Naira funding</b><span>Bank transfer in, USDC out, for users in Nigeria.</span></li>
          </ol>
        </section>

        <section className="ld-sec">
          <h2>FAQ</h2>
          <div className="ld-faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </section>

        <section className="ld-final">
          <h2>Call it. Lever it. Fade your friends.</h2>
          <a href="/app" className="ld-btn">Launch app</a>
        </section>
      </main>

      <footer className="ld-ft">
        <a href="https://x.com/Syke0x" target="_blank" rel="noreferrer">X @Syke0x</a>
        <span title="The repository goes public after the hackathon">GitHub (soon)</span>
        <a href="/app/how">How it works</a>
        <a href={EXPLORER} target="_blank" rel="noreferrer">Program ↗</a>
        <small>Markets by World on Solana. Leverage runs on devnet with test dollars. Not financial advice.</small>
      </footer>
    </div>
  );
}

/** Light / dark switch; same setting the app uses (localStorage "pally_theme"). */
function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.getAttribute("data-theme") === "dark");
  const flip = () => {
    const t = dark ? "light" : "dark";
    localStorage.setItem("pally_theme", t);
    document.documentElement.setAttribute("data-theme", t);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
    setDark(!dark);
  };
  return (
    <button className="ld-theme" onClick={flip} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
      {dark
        ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>}
    </button>
  );
}

