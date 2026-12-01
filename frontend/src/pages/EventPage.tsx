/** Event: every outcome ranked, with Yes / No on each. */
import { useNavigate, useParams } from "react-router-dom";
import { LegButton, traded } from "../components/Hub";
import { IBack } from "../components/icons";
import { Banner, Skel } from "../components/ui";
import { pct } from "../lib/format";
import { useHub } from "../lib/hooks";
import { validPrice } from "../lib/prefs";

export default function EventPage() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const hub = useHub();
  const e = hub.data?.events.find((x) => x.id === id || x.all.some((o) => o.market_id === id));
  const back = <button className="back2" onClick={() => (history.length > 1 ? nav(-1) : nav("/"))}><IBack size={18} /> Back</button>;
  if (!e) return <div className="page2">{back}{hub.err ? <Banner onRetry={hub.reload}>Couldn't load this market.</Banner> : hub.data ? <div className="empty2">This market is no longer open.</div> : <Skel h={260} r={20} />}</div>;
  return (
    <div className="rd-page" style={{ paddingBottom: 32 }}>
      {back}
      <h1 className="rd-h" style={{ fontSize: 24, lineHeight: 1.15, margin: "4px 0 6px" }}>{e.title}</h1>
      <div className="t3" style={{ fontSize: 12 }}>{e.all.length} outcomes · {e.traded ? traded(e.volume) : "No trades yet"}</div>
      <div className="rd-card" style={{ padding: "2px 14px", margin: "12px 0" }}>
        {e.all.map((o, i) => (
          <div key={o.market_id} className="rd-rank">
            <span className="t3 tnum" style={{ fontWeight: 800, fontSize: 12 }}>{i + 1}</span>
            <div style={{ minWidth: 0 }}>
              <div className="rd-ellip" style={{ fontWeight: 700, fontSize: 14 }}>{o.name}</div>
              <div className="rd-bar" style={{ height: 6, marginTop: 6 }}><i style={{ width: `${validPrice(o.yes) ? Math.round(o.yes * 100) : 0}%` }} /></div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span className="p tnum" style={{ minWidth: 44, textAlign: "right", fontSize: 15 }}>{validPrice(o.yes) ? pct(o.yes) : "—"}</span>
              <LegButton leg={o} label="Yes" />
              <LegButton leg={o} side="NO" label="No" />
            </div>
          </div>
        ))}
      </div>
      <p className="t3" style={{ fontSize: 12 }}>Each outcome is its own World market on Solana. Pay in USDC; winnings settle in CASH, World's dollar stablecoin.</p>
    </div>
  );
}
