import { useEffect, useState } from "react";
import type { Market } from "./types";

export const cents = (p: number | null | undefined) => (p == null ? "—" : `${Math.round(p * 100)}¢`);
export const pct = (p: number | null | undefined) => (p == null ? "—" : `${Math.round(p * 100)}%`);
export const cash = (v: number | null | undefined, dp = 2) => (v == null ? "—" : `${v.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp })} CASH`);
export const signed = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}`);

export function usd(v: number | null | undefined): string {
  if (v == null) return "—";
  const dp = v >= 1000 ? 2 : v >= 1 ? 3 : 5;
  return `$${v.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
export const who = (u: { handle: string | null; wallet: string } | null | undefined) => (u ? (u.handle ? `@${u.handle}` : shortAddr(u.wallet)) : "someone");

/** "5m" / "15m" / "1h" window for Up/Down markets. */
export function windowLabel(m: Market): string | null {
  const s = m.extra.start_time, e = m.end_date;
  if (!s || !e) return null;
  const mins = Math.round((new Date(e).getTime() - new Date(s).getTime()) / 60000);
  return mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
}

export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export function countdown(iso: string | null | undefined, now: number): string {
  if (!iso) return "";
  const d = Math.max(0, new Date(iso).getTime() - now);
  if (d === 0) return "Closing";
  const s = Math.floor(d / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h >= 48) return `${Math.floor(h / 24)}d`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export const timeAgo = (iso: string, now = Date.now()) => {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
