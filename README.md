# Pally

**Leverage on prediction markets, on Solana, built on [World](https://world.xyz).** Go 2–5x long or short on any World market, or fade your friends. Every contract is one person against another and fully collateralised: no liquidation engine, no bad debt. Around it, a social layer: post calls, and friends **copy** (same side) or **fade** (other side) in one tap.

- Landing: **https://pally-alpha.vercel.app**
- App: **https://pally-alpha.vercel.app/app**
- Demo video (2:06): [horizontal](docs/demo/pally-demo-horizontal.mp4) · [vertical](docs/demo/pally-demo-vertical.mp4)

> **Status.** Leverage runs on **Solana devnet** with **pUSDC** (Pally test USDC, no value) and is **not audited**. Spot trading on World markets is on **mainnet** with real USDC through World's API. Not financial advice.

## What it does

- **Leverage (devnet).** Pick a side, 2x–5x and a margin ($5, $10 or $20). Your position lives in a band around the live World price: reach the top edge and you win up to your margin, reach the bottom and you lose it. Max win = max loss. Someone takes the other side (a friend, anyone, or the Pally House bot); both margins lock in the escrow program; a keeper settles at a band edge, at resolution, or at expiry. Settled contracts get a shareable result card.
- **Markets.** Every open World market with live prices, search, and category chips. Sports opens a sub-menu built from live leagues (Football with its own league row, NBA, NFL, NCAA Basketball, NHL, Formula 1, …). Lists show 10 at a time, then 20 / 40 / 100 / View all. A featured carousel rotates football, NBA, politics and other leagues every 5 seconds.
- **Spot (mainnet).** Buy and sell YES/NO on World markets with USDC; the server builds the order through World's API, the user's wallet signs, World's Lander submits it.
- **Calls, copy, fade.** Post a trade as a call; friends copy or fade it in one tap. Each call has an Open Graph share card.
- **Friend vs friend**, **profiles and leaderboard** (win rate, PnL).
- **Log in with email or a wallet.** Email (Privy) creates an embedded Solana wallet; or connect Phantom, Solflare, Backpack. Pally never holds keys. A one-time tutorial runs after the first login.
- **Wallet.** Copy your address; withdraw USDC, CASH or SOL to any Solana address (the server builds the transfer, your wallet signs, the server relays it).
- **Naira deposits** through Fonbnk (`RAMP_MODE=mock` today: labelled demo, no money moves).
- Light and dark themes.

## Why Solana

World's markets *are* Solana programs: each market is a `prediCt` account with YES/NO Token-2022 mints, collateralised 1:1 in **CASH** (a USD stablecoin; winners are paid in CASH automatically). Pally's leverage is its own Anchor program next to them: margins sit in a program vault and can only be paid to the two people in the contract. Sub-second, sub-cent transactions make small positions, band-edge settlement and one-tap copy/fade practical on a phone.

## Pally Leverage (devnet)

| | |
|---|---|
| Program | [`3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV`](https://explorer.solana.com/address/3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV?cluster=devnet) |
| Collateral | pUSDC, mint `B1kvAQyzfgVtCVFhLD9yM2vgU6mYQFTVXRuEuMxuhMkN` (6 decimals). Faucet in the app: 100 pUSDC + a little SOL, once a day. |
| Band | Long: half-width = entry / leverage. Short: (100¢ − entry) / leverage. Contracts = margin × leverage / entry. |
| Caps | On-chain: $20 margin per side per contract, $2,000 locked across the program. |
| Offers | Entry = live mid. Offers live 15 min (house quotes 2 min). An offer whose entry is more than 25% of the band half-width away from the live price is stale: hidden, and accepting it is refused. |

Services (pm2 on the VPS):

- `pally-keeper`: every 5s settles matched contracts (band edge, resolution, expiry) and cancels expired offers.
- `pally-chain-indexer`: reads program events into Postgres (offers, contracts, settlements).
- `pally-mm` ("Pally House"): quotes long and short 3x $5 on the top markets and fades user offers after 10–30 s, within its own caps. Devnet only; refuses to start anywhere else.

What you're trusting (also on `/app/how`): the keeper reports World's price and resolutions (an on-chain resolution check is on the roadmap); Pally holds the program's upgrade key on devnet; the admin can pause new offers, but pausing never blocks settling or cancelling, and no instruction lets the admin move user funds. Details and known limitations: [onchain/README.md](onchain/README.md).

## Architecture

```
frontend/            React + Vite. "/" = landing (no wallet code); "/app" = the app (wallet-adapter + Privy, lazy-loaded)
api/index.py         Vercel Python function -> FastAPI app (backend/app) under /api, /c/*, /x/*
api/og.mjs           Vercel Node function -> @vercel/og share cards under /og/*
onchain/             Anchor program pally_leverage (sBPF v3 build with Solana 4.x tools), tests, deploy scripts
backend/app/
  indexer.py                pm2 "pally-indexer": World markets + live bid/ask from World's API into Postgres
  adapters/db_cache.py      the API reads markets (by category / league) from Postgres only
  adapters/world_chain.py   on-chain reader: markets, fills, Pyth prices, resolution (fallback source)
  lev/                      leverage: chain (IDL-driven tx builder), mark (live mid, stale rule), keeper,
                            chain_indexer, house (Pally House bot)
  routers/                  markets (+ /leagues, orders), social (auth, calls, copy/fade, follows, FvF,
                            leaderboard), devnet (faucet, leverage create/accept/cancel, book, positions, stats),
                            wallet (withdraw), ramp
Postgres (Neon)      users, calls, market cache, leverage offers/contracts/settlements, KV
```

All transactions are built server-side unsigned, signed in the user's wallet, and relayed by the server. The server never signs for a user.

## Environment

| Var | Notes |
|---|---|
| `DATABASE_URL` | Postgres. SQLite locally by default. |
| `SESSION_SECRET` | Random 32+ bytes; signs sign-in nonces and sessions. |
| `ADAPTER` | `db` on Vercel (reads Postgres); `world_chain` for local work. |
| `SOLANA_RPC_URL` | Mainnet RPC (server only). |
| `WORLD_API_KEY`, `WORLD_API_KEY_HEADER` | World catalog, live prices and orders. Server only, never shipped to the browser. |
| `ORDER_VENUE` | `world` (production) or `dflow`. |
| `TRADING_ENABLED`, `TRADING_WALLETS` | Spot trading for everyone, or only for listed test wallets. Needs the venue's key. |
| `PRIVY_APP_ID` | Enables email login. Empty = wallet connect only. |
| `LEV_CLUSTER`, `LEV_RPC_URL`, `LEV_PROGRAM_ID`, `LEV_MINT`, `LEV_TREASURY` | Leverage (devnet). |
| `LEV_KEEPER_KEY`, `LEV_HOUSE`, `LEV_HOUSE_KEY`, `LEV_FAUCET_SECRET` | Keeper, house and faucet keys: VPS only, never in git. The keeper key is separate from the admin and upgrade keys. |
| `RAMP_MODE`, `FONBNK_*` | Naira ramp: `mock`, `sandbox` or `live`. |

Check a trading key without signing anything: `cd backend && .venv/bin/python scripts/check_keys.py`.

## Run locally

```bash
cd backend && uv venv --python 3.11 .venv && uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8040        # API (SQLite by default)
.venv/bin/python -m app.indexer                             # World markets indexer
.venv/bin/python -m app.lev.keeper                          # leverage keeper (devnet)
cd ../frontend && npm install && npm run dev               # proxies /api to :8040
```

Program: `cd onchain && scripts/build.sh && anchor test` (see [onchain/README.md](onchain/README.md)).

## Deploy

One Vercel project: `frontend/dist` static, `api/index.py` (FastAPI) and `api/og.mjs` as functions (see `vercel.json`). The indexer, keeper, chain indexer and Pally House run on a VPS under pm2 and share the same Postgres.

## Demo video

`docs/demo/` holds both cuts and the pipeline that made them ([docs/demo/pipeline/README.md](docs/demo/pipeline/README.md)): narration first, the real app recorded on devnet in step with the voice, then rendered in two layouts. The social scene uses sample data, labelled "Example" on screen. Older walkthrough: [DEMO.md](DEMO.md).
