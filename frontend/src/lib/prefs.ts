/** Price format (sportsbook odds or cents), stored per browser. */
import { useSyncExternalStore } from "react";

export type PriceFmt = "odds" | "cents";
const KEY = "pally_price_fmt";
const subs = new Set<() => void>();

export function getFmt(): PriceFmt {
  return (localStorage.getItem(KEY) as PriceFmt) || "odds";
}
export function setFmt(f: PriceFmt) {
  localStorage.setItem(KEY, f);
  subs.forEach((s) => s());
}
export function usePriceFmt(): PriceFmt {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, getFmt, () => "odds");
}

/** Decimal odds = payout per 1 staked = 1 / price. */
export function formatPrice(p: number | null | undefined, fmt: PriceFmt): string {
  if (!validPrice(p)) return "—";
  return fmt === "odds" ? (1 / p).toFixed(2) : `${Math.round(p * 100)}¢`;
}

/** A price is real only strictly between 0 and 1. Labels and buttons both use this. */
export const validPrice = (p: number | null | undefined): p is number => p != null && p > 0 && p < 1;
