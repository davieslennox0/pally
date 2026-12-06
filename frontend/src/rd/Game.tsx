/** Game hub: hero (crests, kick-off, markets) → market tabs → market rows. World markets for the fixture. */
import { useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { IBack } from "./icons";
import { hub, kickoff, useCached, useNow, type HubGame } from "./lib";
import { clock, parseScore } from "./live";
import type { SlipLeg } from "./slip-ctx";
import { FmtToggle, PriceButton, Skel, TeamCrest } from "./ui";

const TABS = ["Win / Draw / Win", "Over / Under", "Spread", "More"] as const;
type Tab = (typeof TABS)[number];

export function tabOf(title: string): Tab {
  const t = title.toLowerCase();
  if (/win by more than|spread|handicap/.test(t)) return "Spread";
  if (/total|over \d|under \d/.test(t)) return "Over / Under";
  if (/^will .+ win\?$|draw/.test(t)) return "Win / Draw / Win";
  return "More";
}

type Line = { market_id: string; question: string; yes: number | null };

export default function RdGame() {
  const { key = "" } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const now = useNow();
  const fromState = (loc.state as { game?: HubGame } | null)?.game ?? null;
  const all = useCached("games:200", () => hub.games(200).then((r) => r.games));
  const g: (HubGame & { lines?: Line[] }) | null = fromState ?? all.data?.find((x) => x.key === key) ?? null;
  const [tab, setTab] = useState<Tab | null>(null);

  const rows = useMemo(() => {
    if (!g) return new Map<Tab, Line[]>();
    const out = new Map<Tab, Line[]>();
    out.set("Win / Draw / Win", g.main.filter((o) => o.market_id).map((o) => ({ market_id: o.market_id!, question: o.title, yes: o.price })));
    for (const l of g.lines || []) { const k = tabOf(l.question); out.set(k, [...(out.get(k) || []), l]); }
    return out;
  }, [g]);
  const tabs = TABS.filter((t) => rows.get(t)?.length);
  const cur = tab && rows.get(tab)?.length ? tab : tabs[0] ?? null;

  if (!g) return <div className="page2"><button className="back2" onClick={() => nav(-1)}><IBack size={18} />Back</button>{all.data ? <div className="empty2">This game is no longer open.</div> : <Skel h={220} r={20} />}</div>;
  const k = kickoff(g.start_time || g.end_date, now);
  const d = g.start_time || g.end_date ? new Date((g.start_time || g.end_date)!) : null;
  const isLiveG = g.status === "live";
  const sc = parseScore(g.score);
  const teams = g.teams || ["", ""];
  const legOf = (l: Line, side: "YES" | "NO"): SlipLeg | null => {
    const p = side === "YES" ? l.yes : l.yes == null ? null : 1 - l.yes;
    return { gameKey: key, marketId: l.market_id, outcomeId: side, label: side === "YES" ? "Yes" : "No", price: p ?? 0, game: g.title, title: l.question };
  };

  return (
    <div className="page2">
      <button className="back2" onClick={() => (history.length > 1 ? nav(-1) : nav("/"))}><IBack size={18} />Back</button>
      <section className="hero2" aria-label={g.title}>
        <div className="feat-mid">
          <span className="feat-team"><TeamCrest name={teams[0]} size={52} logo={g.logos?.[0]?.logo} /><span>{teams[0]}</span></span>
          <span>
            {isLiveG && sc ? <span className="kick tnum" style={{ color: "var(--score)" }}>{sc.home} – {sc.away}</span>
              : <span className="kick tnum">{d ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }) : "—"}</span>}
            <span style={{ display: "block", fontSize: 12, marginTop: 4, color: isLiveG ? "var(--primary)" : "var(--hero-text-3)", fontWeight: isLiveG ? 800 : 400 }}>
              {isLiveG ? `LIVE · ${clock(g.period, g.elapsed)}` : d ? `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${/^in /.test(k.text) ? ` · ${k.text}` : ""}` : k.text}</span>
          </span>
          <span className="feat-team"><TeamCrest name={teams[1]} size={52} logo={g.logos?.[1]?.logo} /><span>{teams[1]}</span></span>
        </div>
        <div className="hero2-stats">
          <span><b className="tnum">{g.market_count}</b>markets</span>
          <span><b className="tnum">{g.friends ?? 0}</b>friends</span>
        </div>
      </section>
      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
        <div className="utabs grow" role="tablist" aria-label="Market types">
          {tabs.map((t) => <button key={t} role="tab" aria-selected={cur === t} className={cur === t ? "on" : ""} onClick={() => setTab(t)}>{t === "Win / Draw / Win" && !g.tags.includes("soccer") ? "Winner" : t}</button>)}
        </div>
        <FmtToggle />
      </div>
      {!cur ? <div className="empty2">No open markets for this game.</div> : (
        <div className="list">
          {(rows.get(cur) || []).map((l) => (
            <div key={l.market_id} className="gmk">
              <div className="gmk-q">{l.question}</div>
              <div className="pgrid n2">
                <PriceButton size="row" label="Yes" leg={l.yes == null ? null : legOf(l, "YES")} />
                <PriceButton size="row" label="No" leg={l.yes == null ? null : legOf(l, "NO")} />
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="t3" style={{ fontSize: 12, marginTop: 10 }}>Markets and kick-off times by World on Solana.</p>
    </div>
  );
}
