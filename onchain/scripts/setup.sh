#!/usr/bin/env bash
# Toolchain for the Codespace build: Rust, Solana CLI, Anchor 0.31.1, Node/Yarn.
set -euo pipefail
if ! command -v anchor >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash
fi
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
avm install 0.31.1 >/dev/null 2>&1 || true
avm use 0.31.1
command -v yarn >/dev/null 2>&1 || npm i -g yarn
rustc --version; solana --version; anchor --version; node --version; yarn --version
