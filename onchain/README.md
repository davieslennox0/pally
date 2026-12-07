# Pally Leverage (devnet)

Peer-to-peer, fully collateralised leverage on World prediction-market prices. Devnet only.

- Program: `3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV` ([explorer](https://explorer.solana.com/address/3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV?cluster=devnet))
- Collateral: pUSDC "Pally USDC" test mint `B1kvAQyzfgVtCVFhLD9yM2vgU6mYQFTVXRuEuMxuhMkN` (6 decimals, free from `POST /api/devnet/faucet`)
- IDL: `idl/pally_leverage.json`
- Build: `scripts/build.sh` (Solana 4.x `cargo-build-sbf`, sBPF v3; devnet runs Agave 4.5 and rejects older sBPF v0 builds). Deploy: `scripts/deploy_devnet.sh`.

## Services (backend/app/lev)
- `pally-keeper`: every 5s, settles matched contracts from World's live order-book mid (band edge, expiry, resolution). Logs every tx signature.
- `pally-chain-indexer`: program events into Postgres (`lev_offers`, `lev_contracts`, `lev_settlements`); served at `GET /api/devnet/leverage`.
- Faucet: 100 pUSDC (+0.05 devnet SOL if the wallet has almost none), once per wallet per 24h.

## Known limitations
- **The keeper is trusted for prices and resolutions.** The program checks that the reported price is consistent with the settle reason (band edge, 0/10000 for resolved, past expiry), but it can't verify that the price is real.
- **A missing recipient token account blocks settlement.** Payouts go to the maker's and taker's existing pUSDC accounts. If one of them closes theirs, `settle` fails until they open it again. Mutual close and refund-after-expiry are still available.

## Roadmap
- Verify `Resolved` settlements on-chain by reading World's `prediCt` market account (the outcome written by `determine_outcome`). World doesn't publish the IDL, so the account layout isn't confirmed. Ship this once the layout is published or verified against several resolved markets.
- Create the recipient's token account inside `settle` (paid from the vault's rent refund), so a closed account can't block payout.
