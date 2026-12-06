/** Shared list components: politics & world card (§4.9), match row (§4.7), featured match card (§4.4). */
import { Link } from "react-router-dom";
import { IUsers } from "./icons";
import { clock, parseScore } from "./live";
import { kickoff, type HubEvent, type HubGame, type MainOutcome } from "./lib";
import { compactUsd } from "./prefs";
import type { SlipLeg } from "./slip-ctx";
import { PriceButton, TeamCrest } from "./ui";

export function gameLeg(g: HubGame, o: MainOutcome): SlipLeg | null {
  if (!o.market_id) return null;     // markets with no trade yet stay tappable; the button shows "—"
  return { gameKey: g.key, marketId: o.market_id, outcomeId: o.side, label: o.name, price: o.price ?? 0,
    game: g.title, title: o.title, legId: o.leg_id, conditionId: o.condition_id, endDate: o.end_date, image: o.image };
}

const LEAGUES: Record<string, string> = {
  epl: "Premier League", "premier-league": "Premier League", ucl: "Champions League", uel: "Europa League", uecl: "Conference League",
  "la-liga": "LaLiga", laliga: "LaLiga", lal: "LaLiga", "serie-a": "Serie A", sea: "Serie A", bundesliga: "Bundesliga", bun: "Bundesliga",
  "ligue-1": "Ligue 1", fl1: "Ligue 1", ere: "Eredivisie", ned2: "Eerste Divisie", por: "Primeira Liga", tur: "Süper Lig", spl: "Saudi Pro League",
  efl: "Championship", efa: "FA Cup", mls: "MLS", bra: "Brasileirão", arg: "Liga Profesional", mex: "Liga MX", jap: "J1 League", kor: "K League",
  aze1: "Azerbaijan Premier League", uzb1: "Uzbekistan Super League", qat1: "Qatar Stars League", thai: "Thai League 1", tha1: "Thai League 1",
  par1: "Paraguay Primera", chl2: "Chile Primera B", "australian-a-league": "A-League", "ukraine-premier-liha": "Ukrainian Premier League",
  "israel-premier-league": "Israeli Premier League", nba: "NBA", nfl: "NFL", nhl: "NHL", mlb: "MLB", cfb: "College Football", cbb: "College Basketball",
  ncaab: "College Basketball", "counter-strike-2": "CS2", cs2: "CS2", "dota-2": "Dota 2", "league-of-legends": "LoL", valorant: "Valorant",
  "honor-of-kings": "Honor of Kings", "call-of-duty": "Call of Duty",
};
export function leagueOf(g: HubGame): string {
  const named = (g as HubGame & { league?: string }).league;
  if (named) return named;
  const raw = g.tags.find((t) => !["sports", "games", "soccer", "basketball", "esports", "football", "hockey", "tennis", "cricket"].includes(t));
  if (!raw) return "Sports";
  if (LEAGUES[raw]) return LEAGUES[raw];
  return /^[a-z]{2,4}\d?$/.test(raw) ? raw.toUpperCase() : raw.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const leftOf = (iso: string | null, now: number) => {
  if (!iso) return "";
  const d = new Date(iso).getTime() - now;
  if (d <= 0) return "Ending";
  const h = d / 3600e3;
  return h < 24 ? `${Math.max(1, Math.round(h))}h left` : h < 24 * 60 ? `${Math.round(h / 24)}d left` : new Date(iso).toLocaleDateString(undefined, { month: "short", year: "numeric" });
};

export function PolCard({ ev, now, friends }: { ev: HubEvent; now: number; friends?: number }) {
  const first = ev.outcomes[0];
  if (!first) return null;
  const leg = (o: typeof first, side: "YES" | "NO", label: string): SlipLeg => ({
    gameKey: `ev:${ev.id}`, marketId: o.market_id, outcomeId: side, label, price: side === "YES" ? o.yes : o.no,
    game: ev.title, title: o.question, endDate: o.end_date ?? ev.end_date, image: ev.image });
  const two = !ev.multi;
  const names = two && first.outcomes.length === 2 && !/^yes$/i.test(first.outcomes[0]) ? first.outcomes : ["Yes", "No"];
  return (
    <article className="pcard">
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <Link to={`/m/${first.market_id}`} className="pcard-q grow">{two ? first.question || ev.title : ev.title}</Link>
        <span className="t3" style={{ fontSize: 11, flex: "none", paddingTop: 2 }}>{leftOf(ev.end_date, now)}</span>
      </div>
      {two ? (
        <>
          <div className="pbar" aria-hidden><i style={{ width: `${Math.round(first.yes * 100)}%` }} /></div>
          <div className="pgrid n2">
            <PriceButton size="row" label={names[0]} leg={leg(first, "YES", names[0])} />
            <PriceButton size="row" label={names[1]} leg={leg(first, "NO", names[1])} />
          </div>
        </>
      ) : (
        <div>
          {ev.outcomes.slice(0, 3).map((o) => (
            <div key={o.market_id} className="prow2">
              <span className="prow2-n"><span className="clamp2">{o.name}</span><span className="pbar3" aria-hidden><i style={{ width: `${Math.max(1, Math.round(o.yes * 100))}%` }} /></span></span>
              <PriceButton size="row" bare label={o.name} leg={leg(o, "YES", o.name)} />
            </div>
          ))}
          {ev.more > 0 && <Link to={`/m/${first.market_id}`} className="sec-a" style={{ display: "inline-flex", alignItems: "center" }}>+{ev.more} more</Link>}
        </div>
      )}
      {friends ? <div className="pcard-ctx row" style={{ gap: 4 }}><IUsers size={14} />{friends} friend{friends === 1 ? "" : "s"} on this</div>
        : ev.volume >= 1000 ? <div className="t3" style={{ fontSize: 11 }}>{compactUsd(ev.volume)} traded</div> : null}
    </article>
  );
}

/** "Sat 29 Nov · 20:00". */
export function whenText(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date} · ${time}`;
}

/** LIVE row: real-time score per team + match clock, prices still one tap. */
export function LiveRow({ g, live }: { g: HubGame; live?: { score?: string | null; period?: string | null } }) {
  const teams = g.teams || [g.title, ""];
  const sc = parseScore(live?.score ?? g.score);
  const short = g.main.length === 3 ? ["1", "X", "2"] : ["1", "2"];
  return (
    <Link to={`/g/${encodeURIComponent(g.key)}`} className="mrow live-row" state={{ game: g }}>
      <div className="mrow-l">
        <span className="mrow-meta"><i className="live-dot" aria-hidden /> <span className="clk">{clock(live?.period ?? g.period, g.elapsed)}</span> · {leagueOf(g)}</span>
        <span className="mrow-team"><TeamCrest name={teams[0]} logo={g.logos?.[0]?.logo} /><span className="clamp2">{teams[0]}</span><b className="score tnum">{sc?.home ?? "–"}</b></span>
        {teams[1] && <span className="mrow-team"><TeamCrest name={teams[1]} logo={g.logos?.[1]?.logo} /><span className="clamp2">{teams[1]}</span><b className="score tnum">{sc?.away ?? "–"}</b></span>}
      </div>
      <div className="mrow-p">
        {g.main.length ? g.main.map((o, i) => <PriceButton key={o.leg_id} size="md" label={short[i] ?? o.short} leg={gameLeg(g, o)} />) : null}
      </div>
    </Link>
  );
}

export function MatchRow({ g, now, hideLeague }: { g: HubGame; now: number; hideLeague?: boolean }) {
  const k = kickoff(g.start_time || g.end_date, now);
  const teams = g.teams || [g.title, ""];
  const short = g.main.length === 3 ? ["1", "X", "2"] : ["1", "2"];
  return (
    <Link to={`/g/${encodeURIComponent(g.key)}`} className="mrow" state={{ game: g }}>
      <div className="mrow-l">
        <span className="mrow-meta">{hideLeague ? "" : `${leagueOf(g)} · `}{whenText(g.start_time || g.end_date)}{!k.live && /^in /.test(k.text) ? <span className="t3"> · {k.text}</span> : null}</span>
        <span className="mrow-team"><TeamCrest name={teams[0]} logo={g.logos?.[0]?.logo} /><span className="clamp2">{teams[0]}</span></span>
        {teams[1] && <span className="mrow-team"><TeamCrest name={teams[1]} logo={g.logos?.[1]?.logo} /><span className="clamp2">{teams[1]}</span></span>}
      </div>
      <div className="mrow-p">
        {g.main.length ? g.main.map((o, i) => <PriceButton key={o.leg_id} size="md" label={short[i] ?? o.short} leg={gameLeg(g, o)} />)
          : <span className="t3" style={{ fontSize: 11 }}>{g.market_count} markets</span>}
      </div>
    </Link>
  );
}

export function FeaturedCard({ g, now }: { g: HubGame; now: number }) {
  const k = kickoff(g.end_date, now);
  const teams = g.teams || [g.title, ""];
  const d = g.end_date ? new Date(g.end_date) : null;
  return (
    <article className="feat" aria-label={g.title}>
      <div className="feat-top"><span className="t3">{leagueOf(g)}</span></div>
      <Link to={`/g/${encodeURIComponent(g.key)}`} className="feat-mid" state={{ game: g }}>
        <span className="feat-team"><TeamCrest name={teams[0]} size={52} logo={g.logos?.[0]?.logo} /><span>{teams[0]}</span></span>
        <span>
          {<span className="kick tnum">{d ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }) : "—"}</span>}
          <span className="t3" style={{ display: "block", fontSize: 12, marginTop: 4 }}>{k.live ? "Started" : d ? d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }) : ""}</span>
        </span>
        <span className="feat-team"><TeamCrest name={teams[1] || "?"} size={52} logo={g.logos?.[1]?.logo} /><span>{teams[1]}</span></span>
      </Link>
      <div className="feat-social">{g.friends > 0 ? `${g.friends} friend${g.friends === 1 ? "" : "s"} picked this game` : g.volume >= 1000 ? `${compactUsd(g.volume)} traded` : `${g.market_count} markets`}</div>
      {g.main.length > 0 && (
        <div className={`pgrid n${g.main.length === 3 ? 3 : 2}`}>
          {g.main.map((o) => <PriceButton key={o.leg_id} size="lg" label={o.short === "X" ? "Draw" : o.name} leg={gameLeg(g, o)} />)}
        </div>
      )}
    </article>
  );
}
