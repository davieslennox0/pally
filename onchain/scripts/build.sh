#!/usr/bin/env bash
# Build for devnet/mainnet runtimes 4.x: Solana 4.x cargo-build-sbf (sBPF v3) for the program, Anchor for the IDL.
# (Anchor 0.31.1's pinned Solana 2.1 toolchain builds sBPF v0, which devnet 4.5 rejects at deploy.)
set -euo pipefail
S4=$(ls -d ~/.local/share/solana/install/releases/stable-*/solana-release/bin | head -1)
export PATH="$S4:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
cd "$(dirname "$0")/.."
cargo-build-sbf --manifest-path programs/pally_leverage/Cargo.toml --sbf-out-dir target/deploy
mkdir -p target/idl target/types
anchor idl build -o target/idl/pally_leverage.json -t target/types/pally_leverage.ts
cp target/idl/pally_leverage.json idl/pally_leverage.json
