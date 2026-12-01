# Pally demo (about 3 minutes)

Open **https://pally-alpha.vercel.app** on a phone (or a 390px-wide browser window). Tap **Agree** on the first-visit notice.

## 1. The pitch (15s)
"Prediction markets are social, but every app treats them like a trading terminal. Pally is a sportsbook for your group chat: your friends post calls on World's Solana markets, you copy or fade them in one tap, and you can challenge a friend head to head. Naira in, USDC to trade."

## 2. Sportsbook home (30s)
- **Top calls** row: friends' latest calls as stories. Tap one: full-screen call with **Copy** and **Fade**.
- Tiles, then league chips in priority order: Premier League, Champions League, LaLiga…
- **Featured**: a real fixture with crests and kick-off, Yes/No prices from World.
- **Politics & world**: grouped events ("2028 US Presidential Election") with ranked outcomes.
- **Upcoming today**: games by league with kick-off times.
- Toggle **Odds | ¢**.

## 3. A game and a market (30s)
- Tap a game: hero with kick-off, the winner market, plus spread / total lines World runs for it.
- Tap a market: Versus view (price split), **Buy Yes / Buy No**, and **Challenge a friend**.

## 4. Up or Down, 5-minute markets (30s)
- Tile **5-min**: BTC / ETH / SOL, window tabs (5m / 15m / 1h), countdown, **price to beat** at the window's open vs the live oracle price. **Open more** adds XRP and HYPE.
- "These markets settle every five minutes on Solana; World pays winners automatically."

## 5. Log in and make a call (40s)
- **Log in → Continue with email** (embedded Solana wallet, no app needed) or **Connect a Solana wallet**.
- Pick a market → trade sheet: amount in **USDC**, quote preview, payout.
  - With trading enabled: **Buy** → wallet signs → on-chain → call posted with the transaction.
  - Before the DFlow key lands: "Place · Trading opens soon"; use **Post call (no trade)** to show the social flow.
- The call page shows its **share card**; **Share call** opens WhatsApp / X / Telegram with the card preview.

## 6. Friend vs friend (20s)
- On a market: **Challenge a friend** → side + stake → link. The challenge page shows both seats, spectators backing each side, and the share card. Settles from World's on-chain result.

## 7. Naira in (20s)
- Tap **+** next to your handle → **Add money**: ₦ amount, rate, fee, **You get $X USDC**, then the status tracker.
- In demo mode it's labelled **Demo deposit · no real money moves**; live mode goes through Fonbnk to Solana USDC.

## 8. Close (15s)
- **Leaders**: top callers by PnL / accuracy, from settled calls.
- "Everything is read from Solana: World's market accounts, fills, oracle prices and resolution. Pally never holds keys or funds."

---

**Before demoing:** set `DFLOW_API_KEY` and `TRADING_ENABLED=true` for live trades and prices; add Fonbnk sandbox credentials and `RAMP_MODE=sandbox` for real naira; seed two or three accounts with calls so the stories row and leaderboard aren't empty.
