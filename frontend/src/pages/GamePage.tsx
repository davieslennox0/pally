/** Game hub: two teams, moneyline, then every spread / total line World runs for the game. */
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { LegButton, TeamCrest, traded } from "../components/Hub";
import { IBack } from "../components/icons";
import { Banner, SectionHeader, Skel } from "../components/ui";
import { useHub } from "../lib/hooks";
import type { HubGame } from "../lib/types";

export default function GamePage() {
  const { key = "" } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const hub = useHub();
  const g: HubGame | undefined = (loc.state as { game?: HubGame } | null)?.game ?? hub.data?.games.find((x) => x.key === key);
  const back = <button className="back2" onClick={() => (history.length > 1 ? nav(-1) : nav("/"))}><IBack size={18} /> Back</button>;
  if (!g) return <div className="page2">{back}{hub.err ? <Banner onRetry={hub.reload}>Couldn't load this game.</Banner> : hub.data ? <div className="empty2">This game is no longer open.</div> : <Skel h={220} r={20} />}</div>;
  const totals = g.lines.filter((l) => l.kind === "total");
  const spreads = g.lines.filter((l) => l.kind === "spread");
  return (
    <div className="page2">
      {back}
      <div className="hero2">
        <div className="t3" style={{ fontSize: 12, fontWeight: 700, textAlign: "center" }}>{g.league}</div>
        <div className="feat-mid" style={{ marginTop: 10 }}>
          <span className="feat-team"><TeamCrest name={g.teams[0]} logo={g.logos[0]} size={56} /><span>{g.teams[0]}</span></span>
          <span className="kick">VS</span>
          <span className="feat-team"><TeamCrest name={g.teams[1]} logo={g.logos[1]} size={56} /><span>{g.teams[1]}</span></span>
        </div>
        <div className="hero2-stats"><span><b>{g.market_count}</b>markets</span><span><b>{g.traded ? traded(g.volume).replace(" traded", "") : "—"}</b>traded</span></div>
      </div>
      <SectionHeader title="Winner" />
      <div className="pgrid n2">
        <LegButton leg={g.main[0]} size="lg" label={g.teams[0]} />
        <LegButton leg={g.main[1]} size="lg" label={g.teams[1]} />
      </div>
      {spreads.length > 0 && (
        <>
          <SectionHeader title="Winning margin" />
          <div className="list">{spreads.map((l) => (
            <div key={l.market_id} className="gmk">
              <div className="gmk-q">{l.team} by more than {l.line} {l.unit}</div>
              <div className="pgrid n2"><LegButton leg={l} size="row" label="Yes" /><LegButton leg={l} side="NO" size="row" label="No" /></div>
            </div>))}</div>
        </>
      )}
      {totals.length > 0 && (
        <>
          <SectionHeader title="Total" />
          <div className="list">{totals.map((l) => (
            <div key={l.market_id} className="gmk">
              <div className="gmk-q">Over {l.line} total {l.unit}</div>
              <div className="pgrid n2"><LegButton leg={l} size="row" label="Over" /><LegButton leg={l} side="NO" size="row" label="Under" /></div>
            </div>))}</div>
        </>
      )}
      <p className="t3" style={{ fontSize: 12, marginTop: 14 }}>Markets by World on Solana. Prices are the last trade seen on-chain.</p>
    </div>
  );
}
