/** Your World positions (outcome tokens in your wallet) with Sell. */
import { Link } from "react-router-dom";
import { useTrade } from "../App";
import { api } from "../lib/api";
import { cents } from "../lib/format";
import { usePoll } from "../lib/hooks";
import { SectionHeader } from "./ui";
import { MainnetPill } from "../lev/ui";

export function Positions({ wallet }: { wallet: string }) {
  const trade = useTrade();
  const r = usePoll(`pos:${wallet}`, () => api.positions(wallet).then((x) => x.positions), 30000);
  const ps = r.data ?? [];
  const total = ps.reduce((s, p) => s + (p.value ?? 0), 0);
  async function sell(marketId: string, side: "YES" | "NO", shares: number) {
    const m = await api.market(marketId).catch(() => null);
    if (m) trade({ market: m, side, sell: { shares } });
  }
  return (
    <section aria-label="Your positions">
      <SectionHeader title="Spot positions" right={<span className="row" style={{ gap: 8 }}><MainnetPill />{ps.length ? <span className="t3 tnum" style={{ fontSize: 13, fontWeight: 700 }}>${total.toFixed(2)}</span> : null}</span>} />
      {!r.data ? <div className="empty2">Loading…</div> : !ps.length ? <div className="empty2">No open positions. <Link to="/markets" className="link2">Find a market</Link></div> : (
        <div className="list">{ps.map((p) => (
          <div key={`${p.market_id}:${p.side}`} className="mrow">
            <div className="mrow-l">
              <span className="mrow-meta">{p.shares.toFixed(2)} {p.label} · {cents(p.price)}{p.value != null ? ` · $${p.value.toFixed(2)}` : ""}</span>
              <Link to={`/m/${p.market_id}`} className="mrow-q clamp2">{p.question}</Link>
            </div>
            {p.open ? <button className="rd-btn line" style={{ minHeight: 38 }} onClick={() => sell(p.market_id, p.side, p.shares)}>Sell</button>
              : <span className="t3" style={{ fontSize: 12 }}>Settling</span>}
          </div>))}</div>
      )}
    </section>
  );
}
