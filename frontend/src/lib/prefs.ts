/** Price format (sportsbook odds or cents), stored per browser. */
import { useSyncExternalStore } from "react";

export type PriceFmt = "odds" | "cents";
const KEY = "pally_price_fmt";
const subs = new Set<() => void>();

export function getFmt(): PriceFmt {
  return (localStorage.getItem(KEY) as PriceFmt) || "cents";
}
export function setFmt(f: PriceFmt) {
  localStorage.setItem(KEY, f);
  subs.forEach((s) => s());
}
export function usePriceFmt(): PriceFmt {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, getFmt, () => "cents");
}

/** Decimal odds = payout per 1 staked = 1 / price. */
export function formatPrice(p: number | null | undefined, fmt: PriceFmt): string {
  if (!validPrice(p)) return "—";
  if (fmt === "odds") return p < 0.01 ? "99+" : (1 / p).toFixed(2);
  const c = Math.round(p * 1000) / 10;
  return `${c % 1 === 0 ? c.toFixed(0) : c.toFixed(1)}¢`;
}

/** A price is real only strictly between 0 and 1. Labels and buttons both use this. */
export const validPrice = (p: number | null | undefined): p is number => p != null && p > 0 && p < 1;
