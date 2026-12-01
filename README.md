# Pally

Social prediction markets on Solana, built on **World** (world.xyz). Friends post calls on World markets; everyone else can **copy** (same side) or **fade** (other side) in one tap, challenge each other friend-vs-friend, and climb the leaderboard. The hero screen is World's 5-minute / 15-minute / hourly **BTC, ETH, SOL Up or Down** markets, with a live countdown, the price to beat and the live Pyth price against it.

## Why Solana

World's markets live on Solana: each market is a `prediCt` account with YES/NO Token-2022 mints, collateralised 1:1 in CASH. Everything Pally shows is read straight from the chain: markets, last traded prices, Pyth reference prices and resolution. Trades are Solana transactions that users sign in their own wallets.

## Architecture

```
frontend/   React + Vite PWA · Solana wallet-adapter (Phantom, Solflare, Backpack + Phantom mobile deep link)
backend/    FastAPI · SQLAlchemy (SQLite locally, Postgres in production)
  app/adapters/world_chain.py   World markets from Solana (ADAPTER=world_chain, default)
  app/adapters/dflow.py         DFlow official API: metadata + /order (ADAPTER=dflow)
  app/adapters/world.py         World catalog proxy (ADAPTER=world; currently 401)
  app/routers/markets.py        markets, live prices, quote, order (flagged), submit (flagged), balance
  app/routers/social.py         wallet sign-in, profiles, follows, calls, copy/fade, leaderboard, FvF, settlement
api/index.py  Vercel Python entrypoint (serves backend under /api)
```

| Concern | How |
|---|---|
| Market discovery | `getProgramAccounts` on World's `prediCt` program (320-byte Market accounts; settled markets are closed on-chain, so every account found is open). Decodes collateral (CASH), YES/NO mints, open/close timestamps. |
| Titles | Token-2022 `tokenMetadata` on the outcome mints; sports/long-dated questions from the mint's metadata URI. |
| Prices | **Last traded**: CASH per outcome token from recent fills (token-balance deltas). Labelled as such; not a live quote. |
| Price to beat | Pyth push-oracle account on Solana: the update in force at the market's open time. Live price: the same account now. |
| Trading | `TRADING_ENABLED=false` until a DFlow API key is set. The trade sheet shows a quote preview and a disabled **Place**. When live: server asks DFlow `/order` for an unsigned tx → the user's wallet signs → server relays it. Pally never holds keys. |
| Settlement | World pays winners automatically. Pally settles calls from World's on-chain `determine_outcome` (0 = NO, 10000 = YES). |
| Auth | Sign a message with the wallet (ed25519) → HMAC nonce check → session token. |

## Environment

| Var | Notes |
|---|---|
| `SOLANA_RPC_URL` | Helius (or any RPC that serves `getProgramAccounts`). Server-side only. |
| `SESSION_SECRET` | Random 32+ bytes. Required for sign-in. |
| `DATABASE_URL` | `postgres://…` in production. Defaults to SQLite in `backend/data/`. |
| `ADAPTER` | `world_chain` (default) · `dflow` · `world` |
| `DFLOW_API_KEY` / `DFLOW_TRADE_URL` / `DFLOW_METADATA_URL` | Official DFlow access. With a key: `DFLOW_TRADE_URL=https://quote-api.dflow.net`. |
| `TRADING_ENABLED` | `true` only once `DFLOW_API_KEY` is set. |
| `APP_NAME` | Defaults to `Pally`. |

## Local

```bash
cd backend && uv venv --python 3.11 .venv && uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8040
.venv/bin/python scripts/world_markets.py        # print live World markets
cd ../frontend && npm install && npm run dev     # proxies /api to :8040
```

## Deploy

Vercel, one project: the frontend builds to `frontend/dist`, and `api/index.py` serves the FastAPI app under `/api/*` (see `vercel.json`).
