export type Side = "YES" | "NO";

export interface Outcome { label: string; side: Side; asset_id: string; price: number | null }

export interface Market {
  venue: string;
  id: string;
  question: string;
  event_title?: string | null;
  image: string | null;
  end_date: string | null;
  volume: number;
  outcomes: Outcome[];
  active: boolean;
  closed: boolean;
  accepting_orders: boolean;
  extra: {
    category: string;
    start_time?: string | null;
    close_time?: string | null;
    updown_asset?: string | null;
    league?: string | null;
    price_to_beat?: number | null;
    price_to_beat_source?: string | null;
    price_to_beat_time?: number | null;
    hidden?: boolean;
    live_price?: number | null;
    price_kind?: "last_traded" | "quote";
    last_traded_at?: number | null;
    rules?: string | null;
    status?: string;
    yes_mint?: string;
    no_mint?: string;
  };
}

export interface AppConfig { app_name: string; trading_enabled: boolean; cash_mint: string; price_kind: string; sign_in: boolean; privy_app_id?: string | null }

export interface LivePrice { price: number; publish_time: number; source: string }

export interface Stats { calls: number; open: number; won: number; lost: number; win_rate: number | null; pnl: number }

export interface User {
  id: number; handle: string | null; wallet: string; created_at: string; can_trade?: boolean;
  stats?: Stats; followers?: number; following?: number; you_follow?: boolean;
}

export interface Call {
  id: number; market_id: string; side: Side; amount: number; price: number; tx_sig: string | null;
  status: "open" | "won" | "lost" | "void"; pnl: number | null; question: string; outcome_label: string;
  end_date: string | null; price_to_beat: number | null; created_at: string; copies: number; fades: number;
  user: { handle: string | null; wallet: string } | null;
}

export interface Quote {
  source: "quote" | "dflow" | "estimate" | "none"; action?: "buy" | "sell"; shares?: number; usdc_out?: number; avg_price?: number | null; payout_if_win?: number;
  price_impact_pct?: string; trading_enabled: boolean; note?: string;
}

export interface Fvf {
  slug: string; market_id: string; question: string; stake: number; status: string;
  creator: { handle: string | null; wallet: string; side: Side };
  opponent: { handle: string | null; wallet: string; side: Side; accepted?: boolean } | null;
  spectators: Partial<Record<Side, number>>; created_at: string;
}

export interface LeaderRow { user: { handle: string | null; wallet: string }; pnl: number; won: number; settled: number; accuracy: number | null }

export interface HubLeg { market_id: string; yes: number | null; no: number | null; image?: string | null }
export interface HubLine extends HubLeg { kind: "total" | "spread"; line: number; unit: string; team?: string }
export interface HubGame {
  key: string; league: string; teams: [string, string]; logos: [string | null, string | null];
  main: (HubLeg & { name: string })[]; lines: HubLine[]; volume: number; traded: boolean; market_count: number;
}
export interface HubOutcome extends HubLeg { name: string; volume: number }
export interface HubEvent {
  id: string; title: string; category: string; league: string | null; multi: boolean;
  outcomes: HubOutcome[]; more: number; all: HubOutcome[]; volume: number; traded: boolean;
}
export interface Hub { games: HubGame[]; events: HubEvent[] }
