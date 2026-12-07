import type { Hub, AppConfig, Call, Fvf, LeaderRow, LivePrice, Market, Quote, Side, User } from "./types";

const SESSION_KEY = "pally_session";

export interface Position { market_id: string; question: string; side: Side; label: string; shares: number; price: number | null; value: number | null; end_date: string | null; open: boolean }
export interface RampDeposit { id: number; mode: string; demo: boolean; ngn_amount: number; rate: number; fee_ngn: number; usdc_out: number; wallet: string; status: string; created_at: string }

export const session = {
  get: () => localStorage.getItem(SESSION_KEY),
  set: (t: string | null) => (t ? localStorage.setItem(SESSION_KEY, t) : localStorage.removeItem(SESSION_KEY)),
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function req<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  const tok = session.get();
  if (tok) headers.authorization = `Bearer ${tok}`;
  if (init.json !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(path, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body });
  if (!r.ok) {
    let msg = "Something went wrong.";
    try { const j = await r.json(); msg = typeof j.detail === "string" ? j.detail : msg; } catch { /* not json */ }
    if (r.status === 401 && tok) session.set(null);
    throw new ApiError(r.status, msg);
  }
  return r.json() as Promise<T>;
}

const q_ = (o: Record<string, string | number | undefined>) =>
  "?" + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();

export const api = {
  config: () => req<AppConfig>("/api/config"),
  markets: (category = "all", limit = 60, showAll = true, league?: string) => req<{ markets: Market[] }>(`/api/markets${q_({ category, limit, show_all: showAll ? 1 : 0, league })}`),
  leagues: (category = "sports") => req<{ leagues: { league: string; open: number }[] }>(`/api/leagues${q_({ category })}`),
  hub: () => req<Hub>("/api/hub"),
  rampQuote: (ngn: number) => req<{ mode: string; demo: boolean; ngn_amount: number; rate: number; fee_ngn: number; usdc_out: number; min_ngn: number; max_ngn: number; priced_by_provider: boolean }>(`/api/ramp/quote${q_({ ngn })}`),
  rampStart: (ngn: number) => req<{ deposit: RampDeposit; next: { type: "demo" | "redirect"; url?: string } }>("/api/ramp/deposits", { method: "POST", json: { ngn } }),
  rampDeposit: (id: number) => req<RampDeposit>(`/api/ramp/deposits/${id}`),
  rampDeposits: () => req<{ deposits: RampDeposit[] }>("/api/ramp/deposits"),
  search: (q: string, limit = 20) => req<{ markets: Market[] }>(`/api/search${q_({ q, limit })}`),
  market: (id: string) => req<Market>(`/api/markets/${encodeURIComponent(id)}`),
  live: () => req<{ prices: Record<string, LivePrice> }>("/api/prices/live"),
  quote: (market_id: string, side: Side, amount: number, action: "buy" | "sell" = "buy") => req<Quote>(`/api/quote${q_({ market_id, side, amount, action })}`),
  order: (market_id: string, side: Side, amount: number, action: "buy" | "sell" = "buy") =>
    req<{ transaction: string; last_valid_block_height: number }>("/api/order", { method: "POST", json: { market_id, side, amount, action } }),
  txStatus: (sig: string) => req<{ status: "pending" | "confirmed" | "failed"; error?: string }>(`/api/tx/${sig}`),
  positions: (wallet: string) => req<{ positions: Position[] }>(`/api/positions${q_({ wallet })}`),
  withdrawBuild: (token: "usdc" | "cash" | "sol", to: string, amount: number) =>
    req<{ transaction: string }>("/api/wallet/withdraw", { method: "POST", json: { token, to, amount } }),
  withdrawSend: (tx: string) => req<{ signature: string }>("/api/wallet/send", { method: "POST", json: { transaction: tx } }),
  submit: (tx: string) => req<{ signature: string }>("/api/submit", { method: "POST", json: { transaction: tx } }),
  balance: (wallet: string) => req<{ usdc: number; cash: number; sol: number }>(`/api/balance${q_({ wallet })}`),

  nonce: (wallet: string) => req<{ token: string; message: string }>(`/api/auth/nonce${q_({ wallet })}`),
  verify: (body: { wallet: string; token: string; message: string; signature: string }) =>
    req<{ session: string; user: User }>("/api/auth/verify", { method: "POST", json: body }),
  me: () => req<User>("/api/me"),
  setHandle: (handle: string) => req<User>("/api/me/handle", { method: "POST", json: { handle } }),
  user: (key: string) => req<{ user: User; calls: Call[] }>(`/api/users/${encodeURIComponent(key)}`),
  follow: (key: string) => req<{ following: boolean }>(`/api/follow/${encodeURIComponent(key)}`, { method: "POST" }),

  feed: () => req<{ stories: Call[]; calls: Call[] }>("/api/feed"),
  call: (id: number | string) => req<Call>(`/api/calls/${id}`),
  postCall: (body: { market_id: string; side: Side; amount: number; price: number; tx_sig?: string | null }) =>
    req<Call>("/api/calls", { method: "POST", json: body }),
  copy: (id: number, mode: "copy" | "fade", amount: number, tx_sig?: string | null) =>
    req<{ ok: boolean; side: Side }>(`/api/calls/${id}/copy`, { method: "POST", json: { mode, amount, tx_sig } }),
  leaderboard: (by: "pnl" | "accuracy") => req<{ rows: LeaderRow[] }>(`/api/leaderboard${q_({ by })}`),

  createFvf: (market_id: string, side: Side, stake: number, opponent?: string) => req<Fvf>("/api/fvf", { method: "POST", json: { market_id, side, stake, opponent } }),
  fvfs: () => req<{ open: Fvf[]; mine: Fvf[] }>("/api/fvf"),
  following: () => req<{ users: { handle: string | null; wallet: string }[] }>("/api/me/following"),
  fvf: (slug: string) => req<Fvf>(`/api/fvf/${encodeURIComponent(slug)}`),
  acceptFvf: (slug: string) => req<Fvf>(`/api/fvf/${encodeURIComponent(slug)}/accept`, { method: "POST" }),
  joinFvf: (slug: string, side: Side) => req<Fvf>(`/api/fvf/${encodeURIComponent(slug)}/join`, { method: "POST", json: { side } }),
};
