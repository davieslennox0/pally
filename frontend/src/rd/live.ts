/** Live game state comes from Pally's hub (status, score, period from the league schedule, refreshed by the indexer).
 * This store is kept so components can read a per-game override; nothing pushes into it yet. */
import { useState } from "react";

export interface LiveState { score?: string | null; period?: string | null; live?: boolean; ended?: boolean; at: number }
const state = new Map<number, LiveState>();

export function useLiveScores(): Map<number, LiveState> {
  useState(0);
  return state;
}

/** "1-0" → [1, 0]; esports "5-3|1-0|Bo3" → maps [1, 0] + "Bo3"; tennis "6-4, 2-3" → sets as text. */
export function parseScore(score: string | null | undefined): { home: string; away: string; note?: string } | null {
  if (!score) return null;
  const parts = score.split("|");
  const main = parts.length >= 2 ? parts[1] : parts[0];
  if (/,/.test(main)) {
    const sets = main.split(",").map((x) => x.trim().split("-"));
    return { home: sets.map((x) => x[0]).join(" "), away: sets.map((x) => x[1] ?? "").join(" ") };
  }
  const [h, a] = main.split("-");
  if (a == null) return null;
  return { home: h.trim(), away: a.trim(), note: parts[2] };
}

/** "2H" + "75" → "75'"; "HT" → "HT"; "Q3" → "Q3"; "2/3" (esports) → "Map 2/3". */
export function clock(period: string | null | undefined, elapsed: string | null | undefined): string {
  const p = (period || "").toUpperCase();
  if (elapsed && /^\d+$/.test(String(elapsed)) && /^(1H|2H|ET|ET1|ET2)$/.test(p)) return `${elapsed}'`;
  if (/^\d+\/\d+$/.test(p)) return `Map ${p}`;
  if (p === "HT") return "Half-time";
  if (p === "NS" || !p) return "Live";
  if (p === "SUS") return "Suspended";
  return p;
}
