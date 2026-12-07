/** Demo-video build only (VITE_DEMO_WALLET=1; the route doesn't exist in normal builds).
 *  The real Calls card and the real stale-offer button, filled with SAMPLE data and tagged "Example". */
import { CallCard } from "../components/Calls";
import type { Call } from "../lib/types";
import { DevnetPill } from "./ui";

const SAMPLE: Call = {
  id: 0, market_id: "", side: "YES", amount: 10, price: 0.525, tx_sig: "example", status: "open", pnl: null,
  question: "Will Paris Saint-Germain win?", outcome_label: "Yes", end_date: new Date(Date.now() + 2 * 86400e3).toISOString(),
  price_to_beat: null, created_at: new Date(Date.now() - 4 * 60e3).toISOString(), copies: 0, fades: 0, user: { handle: "ada", wallet: "" },
};

export default function DemoSocial() {
  return (
    <div className="page2">
      <div className="demo-ex">Example · sample data for illustration</div>
      <h1 className="h1" style={{ marginTop: 10 }}>Calls</h1>
      <div id="demo-call"><CallCard c={SAMPLE} now={Date.now()} onCopy={() => undefined} onFade={() => undefined} /></div>
      <h2 className="set-h" style={{ marginTop: 28 }}>An offer after the price moved</h2>
      <section id="demo-stale" className="rd-card lev">
        <div className="row between"><b style={{ fontSize: 15 }}>Pally House · Long 3x · $5</b><DevnetPill /></div>
        <p className="t3" style={{ fontSize: 13, margin: "6px 0 12px" }}>Entry 52.5¢ · price now 61¢</p>
        <button className="cta" disabled>Price moved — offer stale</button>
      </section>
    </div>
  );
}
