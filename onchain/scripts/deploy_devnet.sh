#!/usr/bin/env bash
# Devnet deploy. Keys live in ~/.config/solana (never in git):
#   pally-devnet.json  deployer = upgrade authority = admin (stand-in for the owner's wallet)
#   pally-keeper.json  keeper (separate from admin and upgrade authority)
set -euo pipefail
S4=$(ls -d ~/.local/share/solana/install/releases/stable-*/solana-release/bin | head -1)   # Solana 4.x CLI (matches devnet 4.5)
export PATH="$S4:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
K=~/.config/solana
mkdir -p "$K"
[ -f "$K/pally-devnet.json" ] || solana-keygen new --no-bip39-passphrase -s -o "$K/pally-devnet.json"
[ -f "$K/pally-keeper.json" ] || solana-keygen new --no-bip39-passphrase -s -o "$K/pally-keeper.json"
solana config set --url https://api.devnet.solana.com --keypair "$K/pally-devnet.json" >/dev/null
DEPLOYER=$(solana address)
echo "deployer: $DEPLOYER  keeper: $(solana address -k $K/pally-keeper.json)"
BAL=$(solana balance | awk '{print int($1)}')
if [ "$BAL" -lt 3 ]; then
  for i in 1 2 3; do solana airdrop 2 >/dev/null 2>&1 && break || sleep 8; done
  BAL=$(solana balance | awk '{print int($1)}')
fi
echo "balance: $(solana balance)"
if [ "$BAL" -lt 3 ]; then echo "NEED_FUNDS $DEPLOYER (use faucet.solana.com, devnet, 5 SOL)"; exit 3; fi
solana program deploy target/deploy/pally_leverage.so --program-id target/deploy/pally_leverage-keypair.json \
  --upgrade-authority "$K/pally-devnet.json" -k "$K/pally-devnet.json" -u devnet --with-compute-unit-price 1000
PID=$(solana address -k target/deploy/pally_leverage-keypair.json)
echo "PROGRAM_ID $PID"
solana program show "$PID"
