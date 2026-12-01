# Pally

**Social prediction markets on Solana, built on [World](https://world.xyz).** A sportsbook-style app where friends post calls on World markets and everyone else can **copy** (same side) or **fade** (other side) in one tap, challenge each other friend-vs-friend, and climb the leaderboard. Naira in, USDC to trade, World's CASH out.

Live: **https://pally-alpha.vercel.app**

## What it does

- **Sportsbook home.** Fixtures with kick-off times, team crests and league priority (Premier League, Champions League, LaLiga, Serie A, Bundesliga, Ligue 1, NFL, NBA, then the rest), a Live section, Politics & world event cards, and Upcoming today by league.
- **Up or Down (5-min).** World's 5-minute / 15-minute / hourly BTC, ETH and SOL windows (XRP, HYPE behind "Open more") with a countdown, the price to beat at the window's open, and the live oracle price.
- **Calls, copy, fade.** After a trade a user posts it as a call. Calls appear in friends' stories row and feed; one tap copies or fades it. Each call has a share card (Open Graph image) for WhatsApp, X and Telegram.
- **Friend vs friend.** Pick a side on any market, name a friend or share an open link; spectators back a side. Settles from World's on-chain result.
- **Profiles and leaderboard.** Win rate and PnL from settled calls; rank by PnL or accuracy.
- **Log in with email or a wallet.** Email (Privy) creates an embedded Solana wallet; or connect Phantom, Solflare, Backpack. Either way the wallet signs a nonce to sign in. Pally never holds keys.
- **Naira deposits.** ₦ amount → rate, fee, "You get $X USDC" → status tracker, through Fonbnk (bank transfer to Solana USDC).

## Why Solana

World's markets *are* Solana programs: each market is a `prediCt` account with YES/NO Token-2022 mints, collateralised 1:1 in **CASH** (a Bridge-issued USD stablecoin; 1 CASH = 1 YES + 1 NO, winners paid in CASH automatically). Everything Pally shows comes straight from the chain (market accounts, fills, oracle prices, resolution), trades are Solana transactions the user signs, and USDC → CASH happens inside the same transaction through DFlow. Sub-second, sub-cent transactions are what make one-tap copy/fade and 5-minute markets workable on a phone.

## Architecture

```
frontend/            React + Vite PWA (sportsbook UI), wallet-adapter + Privy (email), lazy-loaded
api/index.py         Vercel Python function -> FastAPI app (backend/app) under /api, /c/*, /x/*
api/og.mjs           Vercel Node function -> @vercel/og share cards under /og/*
backend/app/
  adapters/world_chain.py   World markets from Solana: program scan, metadata, fills, Pyth on-chain, resolution
  adapters/db_cache.py      ADAPTER=db: the API reads markets/hub from Postgres only
  adapters/dflow.py         DFlow /order: quotes + unsigned transactions (USDC in), metadata API
  indexer.py                pm2 "pally-indexer" on a VPS: scan every 15s, hub every 120s, settlement every 5 min
  hub.py, schedule.py       fixtures (kick-off, live state, logos) matched to World win markets; grouped events
  settle.py                 calls + challenges settled from World's determine_outcome
  ramp/fonbnk.py            naira on-ramp (RAMP_MODE=mock|sandbox|live)
  routers/                  markets, social (auth, calls, copy/fade, follows, FvF, leaderboard), ramp
Postgres (Neon)      users, calls, copies, follows, fvf, deposits, market cache, hub, team logos, price-to-beat
```

| Concern | How |
|---|---|
| Market discovery | `getProgramAccounts` on `prediCt` (320-byte Market accounts; settled ones are closed, so every account found is open). |
| Titles, leagues, images | Token-2022 metadata + World's metadata JSON (question, rules, league image). Team crests from World's image host, then the fixture feed. |
| Prices | Last traded price from on-chain fills until live DFlow quotes are enabled; labelled as such. |
| Kick-off times | League fixture schedule, matched to World's per-team win markets. |
| Price to beat | Pyth price on Solana in force at the window's open, stored once per window. |
| Trading | `TRADING_ENABLED` + `DFLOW_API_KEY`: server asks DFlow `/order` for an unsigned transaction (USDC in), the user's wallet signs, the server relays it. |
| Settlement | World's `determine_outcome` (0 = NO, 10000 = YES); World pays winners in CASH automatically. |
| Auth | Wallet signs a nonce message (ed25519) → session token. Email users sign with their Privy embedded wallet. |
| Share cards | `/og/c/:id`, `/og/x/:slug` (1200×630); `/c/:id`, `/x/:slug` carry Open Graph / Twitter tags. |

## Environment

| Var | Notes |
|---|---|
| `SOLANA_RPC_URL` | RPC that serves `getProgramAccounts` (e.g. Helius). Server only. |
| `DATABASE_URL` | Postgres. SQLite locally by default. |
| `SESSION_SECRET` | Random 32+ bytes; signs sign-in nonces and sessions. |
| `ADAPTER` | `db` on Vercel (reads Postgres); `world_chain` for the indexer / local. |
| `PRIVY_APP_ID` | Enables email login. Empty = wallet connect only. |
| `DFLOW_API_KEY`, `DFLOW_TRADE_URL` | Live quotes and orders (`https://quote-api.dflow.net` with a key). |
| `TRADING_ENABLED` | `true` once the DFlow key is set. Until then the trade sheet shows a quote preview and "Trading opens soon". |
| `RAMP_MODE` | `mock` (labelled demo, no money moves), `sandbox`, `live`. |
| `FONBNK_CLIENT_ID`, `FONBNK_CLIENT_SECRET`, `FONBNK_SOURCE`, `FONBNK_URL_SECRET`, `FONBNK_WEBHOOK_SECRET` | Naira ramp (sandbox / live). |

## When the trading key arrives

1. Put it in the server env (never in chat or git): `WORLD_API_KEY=…` (World) or `DFLOW_API_KEY=…` (DFlow), in `/root/pally/.env` for the indexer and in Vercel for the API.
2. Check it: `cd backend && .venv/bin/python scripts/check_keys.py`. It tries the key on the catalog, the order endpoint and DFlow, works out the header format, quotes a live market and requests an unsigned transaction (never signs or sends), then prints the exact settings.
3. Apply what it prints, e.g. `WORLD_API_KEY_HEADER=x-api-key ORDER_VENUE=world TRADING_ENABLED=true`, or `DFLOW_TRADE_URL=https://quote-api.dflow.net ORDER_VENUE=dflow TRADING_ENABLED=true`. Redeploy; `pm2 restart pally-indexer` so the indexer starts overlaying World's live bid/ask on every market.
4. Test with a small amount: buy, wait for confirmation, see the call and the position, sell back.

Built-in safeguards: USDC and SOL balance checks before signing (new email wallets need ~0.006 SOL for fees), on-chain confirmation before a call is posted, readable errors for common order failures, positions with Sell.

## Run locally

```bash
cd backend && uv venv --python 3.11 .venv && uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8040        # API (SQLite by default)
.venv/bin/python -m app.indexer                             # World indexer (needs SOLANA_RPC_URL)
.venv/bin/python scripts/world_markets.py                   # print live World markets
cd ../frontend && npm install && npm run dev               # proxies /api to :8040
```

## Deploy

One Vercel project: `frontend/dist` static, `api/index.py` (FastAPI) and `api/og.mjs` (share cards) as functions (see `vercel.json`). The indexer runs on a VPS under pm2 (`pally-indexer`) and writes to the same Postgres.

Demo walkthrough: [DEMO.md](DEMO.md).
