/** Pally Leverage (Solana devnet, pUSDC) API client. */
import { req } from "../lib/api";

export type LevSide = "long" | "short";

export interface LevMarket { id: string; question: string; image: string | null; league: string | null; yes_label: string; mid: number | null; end_date: string | null }
export interface LevSettlement { price_bps: number; reason: "band_touched" | "resolved" | "expired" | "mutual"; long_payout: number; short_payout: number; sig: string; at: string }
export interface LevRow {
  contract: string; maker: string; maker_label: string | null; maker_side: LevSide; market_ledger: string; market: LevMarket | null;
  entry_bps: number; leverage: number; contracts: number; maker_margin: number; taker_margin: number;
  lower_bps: number; upper_bps: number; offer_expiry_ts: number; expiry_ts: number;
  state: "open" | "matched" | "settled" | "cancelled"; mark_bps: number | null; stale: boolean; expired: boolean; fadeable: boolean;
  created_sig: string; created_at: string | null; taker: string | null; taker_label: string | null; accepted_sig: string | null; accepted_at: string | null;
  settlement: LevSettlement | null;
}
export interface LevActivity extends LevRow { kind: "matched" | "settled"; at: string }

export const PROGRAM_ID = "3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV";
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;

const q = (o: Record<string, string>) => "?" + new URLSearchParams(o).toString();

export const lev = {
  state: (market?: string) => req<{ program: string; mint: string; house: string | null; book: LevRow[]; activity: LevActivity[] }>(`/api/devnet/leverage${market ? q({ market }) : ""}`),
  stats: () => req<{ open_contracts: number; open_offers: number; locked: number; markets_live: number; settled: number; oi: Record<string, number> }>("/api/devnet/stats"),
  activity: () => req<{ activity: LevActivity[] }>("/api/devnet/activity"),
  offer: (c: string) => req<LevRow>(`/api/devnet/offer/${encodeURIComponent(c)}`),
  positions: (wallet: string) => req<{ positions: LevRow[] }>(`/api/devnet/positions${q({ wallet })}`),
  balance: (wallet: string) => req<{ pusdc: number; sol: number }>(`/api/devnet/balance${q({ wallet })}`),
  faucet: (wallet: string) => req<{ sig: string; pusdc: number; sol: number; explorer: string }>("/api/devnet/faucet", { method: "POST", json: { wallet } }),
  create: (b: { wallet: string; market: string; side: LevSide; leverage: number; margin: number }) =>
    req<{ tx: string; contract: string; entry_bps: number; lower_bps: number; upper_bps: number; offer_expiry_ts: number; expiry_ts: number }>("/api/devnet/lev/create", { method: "POST", json: b }),
  accept: (wallet: string, contract: string) => req<{ tx: string; mark_bps: number; taker_margin: number }>("/api/devnet/lev/accept", { method: "POST", json: { wallet, contract } }),
  cancel: (wallet: string, contract: string) => req<{ tx: string }>("/api/devnet/lev/cancel", { method: "POST", json: { wallet, contract } }),
  submit: (tx: string) => req<{ sig: string; explorer: string }>("/api/devnet/lev/submit", { method: "POST", json: { tx } }),
  tx: (sig: string) => req<{ status: "pending" | "confirmed" | "failed"; error?: string }>(`/api/devnet/tx/${sig}`),
};

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesToB64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };

/** Wallet signs the server-built tx; the server relays it to devnet; wait for confirmation. */
export async function signAndSend(unsigned: string, sign: (tx: Uint8Array) => Promise<Uint8Array>): Promise<string> {
  const signed = await sign(b64ToBytes(unsigned));
  const { sig } = await lev.submit(bytesToB64(signed));
  const until = Date.now() + 60000;
  while (Date.now() < until) {
    const s = await lev.tx(sig).catch(() => ({ status: "pending" as const }));
    if (s.status === "confirmed") return sig;
    if (s.status === "failed") throw new Error("The transaction failed on devnet.");
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Devnet is slow to confirm. Check your positions in a minute.");
}

/** Band and payoff, same integer maths as the program (entry/lower/upper in bps, margins in $). */
export function preview(side: LevSide, entryBps: number, leverage: number, margin: number) {
  const e = entryBps, l = leverage, m = margin;
  if (side === "long") {
    const h = Math.floor(e / l), lower = e - h, upper = Math.min(10000, e + h);
    const n = (m * l) / e;
    return { lower, upper, n, win: n * (upper - e), lose: m };
  }
  const room = 10000 - e, h = Math.floor(room / l), upper = e + h, lower = Math.max(0, e - h);
  const n = (m * l) / room;
  return { lower, upper, n, win: n * (e - lower), lose: m };
}

/** P&L for one side at a given price, capped by the band (what settling there would pay). */
export function pnlAt(r: LevRow, side: LevSide, priceBps: number): number {
  const p = Math.min(r.upper_bps, Math.max(r.lower_bps, priceBps));
  const n = r.contracts / 1e6;                       // payout per bps of move, in $
  const longPnl = Math.max(-(r.maker_side === "long" ? r.maker_margin : r.taker_margin), Math.min(r.maker_side === "long" ? r.taker_margin : r.maker_margin, n * (p - r.entry_bps)));
  return side === "long" ? longPnl : -longPnl;
}

export const sideOf = (r: LevRow, wallet: string | null): LevSide | null =>
  wallet === r.maker ? r.maker_side : wallet === r.taker ? (r.maker_side === "long" ? "short" : "long") : null;
export const otherSide = (s: LevSide): LevSide => (s === "long" ? "short" : "long");
export const c = (bps: number | null | undefined) => (bps == null ? "—" : `${(bps / 100).toFixed(bps % 100 ? 1 : 0)}¢`);
export const money = (v: number) => { const r = Math.round(v * 100) / 100; return `$${Number.isInteger(r) ? r : r.toFixed(2)}`; };
export const reasonText = (r: LevSettlement["reason"]) => ({ band_touched: "hit a band edge", resolved: "market resolved", expired: "contract expired", mutual: "closed by both sides" }[r]);
