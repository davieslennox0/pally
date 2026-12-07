# Pally Leverage (devnet)

Peer-to-peer, fully collateralised leverage on World prediction-market prices. Devnet only.

- Program: `3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV` ([explorer](https://explorer.solana.com/address/3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV?cluster=devnet))
- Collateral: pUSDC "Pally USDC" test mint `B1kvAQyzfgVtCVFhLD9yM2vgU6mYQFTVXRuEuMxuhMkN` (6 decimals, free from `POST /api/devnet/faucet`)
- IDL: `idl/pally_leverage.json`
- Build: `scripts/build.sh` (Solana 4.x `cargo-build-sbf`, sBPF v3; devnet runs Agave 4.5 and rejects older sBPF v0 builds). Deploy: `scripts/deploy_devnet.sh`.

## Services (backend/app/lev)
- `pally-keeper`: every 5s, settles matched contracts from World's live order-book mid (band edge, expiry, resolution). Logs every tx signature.
- `pally-chain-indexer`: program events into Postgres (`lev_offers`, `lev_contracts`, `lev_settlements`); served at `GET /api/devnet/leverage`.
- `pally-keeper` also cancels open offers once their offer window has passed (the maker gets a refund).
- `pally-mm` ("Pally House", devnet only; refuses to start on another cluster): quotes LONG and SHORT, 3x, $5, on the
  top 10 eligible markets at the live mid (2-min offer window), re-quoting every 60s or when the mark drifts.
  It auto-fades user offers that are fresh and fit its caps, 10-30s after they appear. Caps: $30 per market, $250 total. Logs PnL every 60s.
- Faucet: 100 pUSDC (+0.05 devnet SOL if the wallet has almost none), once per wallet per 24h.

## Stale-offer protection
- `POST /api/devnet/lev/create` always uses entry = live World mid. User offers stay open 15 min.
- An open offer is **stale** when |entry - mark| > 25% of the band half-width. The chain indexer refreshes this flag.
  `GET /api/devnet/leverage` leaves stale offers out of `book` (`fadeable: false`).
- `POST /api/devnet/lev/accept` re-checks the offer on-chain and the mark before building the transaction ("Price moved — offer stale").
- Devnet test hook: keeper price override per contract (KV `lev_price_override`), ignored on any other cluster.

## Known limitations
- **The keeper is trusted for prices and resolutions.** The program checks that the reported price is consistent with the settle reason (band edge, 0/10000 for resolved, past expiry), but it can't verify that the price is real.
- **A missing recipient token account blocks settlement.** Payouts go to the maker's and taker's existing pUSDC accounts. If one of them closes theirs, `settle` fails until they open it again. Mutual close and refund-after-expiry are still available.

## Roadmap
- Verify `Resolved` settlements on-chain by reading World's `prediCt` market account (the outcome written by `determine_outcome`). World doesn't publish the IDL, so the account layout isn't confirmed. Ship this once the layout is published or verified against several resolved markets.
- Create the recipient's token account inside `settle` (paid from the vault's rent refund), so a closed account can't block payout.
