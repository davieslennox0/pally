/** Redesign plumbing: flag, Pro mode, hub data. */
import { useEffect, useState } from "react";
import { req } from "../lib/api";


// ------------------------------------------------------------------ data
export interface HubCall { card_id?: string; whale_id?: string; user_id?: number; name?: string | null; handle: string; relation: "friend" | "top" | "whale"; side: string; label: string | null; question: string; image: string | null; venue: string; created_at: string }
export interface MainOutcome { short: string; name: string; leg_id: string; side: "YES" | "NO"; label: string; price: number | null; condition_id: string; market_id: string | null; title: string; end_date: string | null; image: string | null }
export interface HubGame { key: string; title: string; end_date: string | null; image: string | null; market_count: number; volume: number; tags: string[]; teams: [string, string] | null; friends: number; main: MainOutcome[]; logos?: (TeamLogo | null)[]; rank?: number;
  status?: "upcoming" | "live"; score?: string | null; period?: string | null; elapsed?: string | null; game_id?: number | null; start_time?: string | null }
export interface FiveRound { market_id: string; slug: string; title: string; start: number; end: string; outcomes: string[]; prices: number[]; volume: number; start_price?: number | null }
export interface FiveCoin { coin: string; name: string; rounds: FiveRound[]; price?: number | null; series?: [number, number][] }
export interface TeamLogo { name: string | null; logo: string | null; abbr: string; color: string | null }
export interface EvOutcome { market_id: string; name: string; question: string; outcomes: string[]; yes: number; no: number; volume: number; end_date: string | null }
export interface HubEvent { id: string; title: string; slug: string | null; image: string | null; end_date: string | null; volume: number; volume_24h: number; tags: string[]; multi: boolean; outcomes: EvOutcome[]; more: number; league?: string | null }
export interface League { name: string; slug: string; sport: string; logo: string | null; open: number; rank: number }
export interface Side2 { YES: number; NO: number }
export interface Sentiment { friends: Side2; fade: Side2 }
export interface Spark { points: number[]; change: number | null }

/** Pally: one /api/hub payload (games + events from World). */
let hubP: Promise<{ games: HubGame[]; events: (HubEvent & { all?: EvOutcome[] })[]; leagues?: League[] }> | null = null;
let hubAt = 0;
const hubData = () => {
  if (!hubP || Date.now() - hubAt > 30000) { hubAt = Date.now(); hubP = req("/api/hub"); hubP.catch(() => { hubP = null; }); }
  return hubP!;
};
const TAG: Record<string, string> = { "pop-culture": "culture", culture: "culture" };

export const hub = {
  games: (limit = 60) => hubData().then((h) => ({ games: h.games.slice(0, limit) })),
  leagues: () => hubData().then((h) => h.leagues ?? []),
  leagueEvents: (name: string) => hubData().then((h) => h.events.filter((e) => e.league === name)),
  events: (tag = "politics", order: "volume24hr" | "endDate" = "volume24hr", limit = 40) => hubData().then((h) => {
    const t = TAG[tag] ?? tag;
    let xs = h.events.filter((e) => e.tags.includes(t));
    if (order === "endDate") xs = [...xs].sort((a, b) => (a.end_date || "9") < (b.end_date || "9") ? -1 : 1);
    return { events: xs.slice(0, limit) };
  }),
  event: (id: string) => hubData().then((h) => {
    const e = h.events.find((x) => x.id === id || x.outcomes.some((o) => o.market_id === id));
    return { event_title: e?.title ?? null, multi: !!e?.multi, outcomes: (e?.all?.length ? e.all : e?.outcomes ?? []).map((o) => ({ id: o.market_id, name: o.name, yes: o.yes, volume: o.volume })) };
  }),
};

// ------------------------------------------------------------------ time
export function useNow(ms = 30000): number {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

/** "Live" / "in 2h 14m" / "Sat 20:00" */
export function kickoff(iso: string | null, now: number): { text: string; live: boolean } {
  if (!iso) return { text: "", live: false };
  const t = new Date(iso).getTime();
  const d = t - now;
  if (d <= 0 && d > -3 * 3600e3) return { text: "Live", live: true };
  if (d <= 0) return { text: "Ended", live: false };
  if (d < 3600e3) return { text: `in ${Math.max(1, Math.round(d / 60e3))}m`, live: false };
  if (d < 24 * 3600e3) return { text: `in ${Math.floor(d / 3600e3)}h ${Math.round((d % 3600e3) / 60e3)}m`, live: false };
  return { text: new Date(t).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }), live: false };
}

export function dayLabel(iso: string | null, now: number): string {
  if (!iso) return "Later";
  const d = new Date(iso), n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(n)) / 864e5);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

export function money(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k`;
  return `$${v.toFixed(0)}`;
}

export const pct = (p: number | null | undefined) => (p == null ? "—" : `${Math.round(p * 100)}%`);
export const cents = (p: number | null | undefined) => (p == null ? "—" : `${Math.round(p * 100)}¢`);

/** Is this market a two-team game? */
export function teamsOf(title: string | null | undefined): [string, string] | null {
  const t = (title || "").replace(/^[^:]{2,40}:\s*/, "").replace(/\s+-\s+.*$/, "");
  const m = t.split(/\s+vs\.?\s+/i);
  return m.length === 2 ? [m[0].trim(), m[1].replace(/\s*\(.*?\)\s*$/, "").trim()] : null;
}

// ------------------------------------------------------------------ tiny SWR cache (survives remounts: no flash, no layout shift)
const swr = new Map<string, unknown>();
export function useCached<T>(key: string, fetcher: () => Promise<T>): { data: T | null; err: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(() => (swr.get(key) as T | undefined) ?? null);
  const [err, setErr] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setErr(false);
    if (swr.has(key)) setData(swr.get(key) as T);
    fetcher().then((v) => { swr.set(key, v); if (alive) setData(v); }).catch(() => alive && !swr.has(key) && setErr(true));
    return () => { alive = false; };
  }, [key, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, err, reload: () => setN((x) => x + 1) };
}

export function prettyTag(t: string): string {
  return t.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Nba|Nfl|Nhl|Mlb|Ucl|Uel|Epl|Mls|Cs2|Lol)\b/g, (x) => x.toUpperCase());
}
