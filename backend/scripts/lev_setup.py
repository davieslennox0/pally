"""One-time devnet setup for Pally Leverage. Idempotent: each step checks whether it's already done.

  - faucet key (pUSDC mint authority; kept separate from the program admin) and treasury key, in ~/.config/solana
  - pUSDC mint ("Pally USDC", 6 decimals) with Metaplex metadata
  - program config: admin = deployer, keeper, treasury, collateral = pUSDC
  - treasury pUSDC account; devnet SOL for the keeper and the faucet (fees, new token accounts)
Writes LEV_MINT / LEV_TREASURY / LEV_KEEPER_KEY to /root/pally/.env.
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from solders.instruction import AccountMeta, Instruction  # noqa: E402
from solders.keypair import Keypair  # noqa: E402
from solders.pubkey import Pubkey  # noqa: E402

from app.lev import chain as C  # noqa: E402

KEYS = Path.home() / ".config/solana"
ENV = Path("/root/pally/.env")
URI = "https://pally-alpha.vercel.app/pusdc.json"
MINT_SPACE = 82


def keypair(name: str) -> Keypair:
    p = KEYS / name
    if not p.exists():
        kp = Keypair()
        p.write_text(json.dumps(list(bytes(kp))))
        p.chmod(0o600)
        print("created", name, kp.pubkey())
    return C.load_keypair(str(p))


def set_env(**kv: str) -> None:
    lines = [l for l in ENV.read_text().splitlines() if l.split("=", 1)[0] not in kv]
    lines += [f"{k}={v}" for k, v in kv.items()]
    ENV.write_text("\n".join(lines) + "\n")
    ENV.chmod(0o600)


def main() -> None:
    rpc = C.Rpc()
    admin = C.load_keypair(str(KEYS / "pally-devnet.json"))
    keeper = C.load_keypair(str(KEYS / "pally-keeper.json"))
    faucet = keypair("pally-faucet.json")
    treasury = keypair("pally-treasury.json")
    mint_kp = keypair("pally-pusdc-mint.json")
    mint = mint_kp.pubkey()
    print("admin", admin.pubkey(), "| keeper", keeper.pubkey(), "| faucet", faucet.pubkey(), "| treasury", treasury.pubkey(), "| pUSDC", mint)

    # SOL for fees: keeper settles, faucet creates token accounts and drips SOL to new testers
    for who, want in ((keeper.pubkey(), 300_000_000), (faucet.pubkey(), 1_000_000_000)):
        have = rpc.balance(who)
        if have < want // 2:
            print("fund", who, rpc.send([C.sol_transfer(admin.pubkey(), who, want - have)], admin))

    # pUSDC mint (authority = faucet) + metadata
    if rpc.call("getAccountInfo", [str(mint), {"encoding": "base64"}])["value"] is None:
        rent = rpc.call("getMinimumBalanceForRentExemption", [MINT_SPACE])
        create = Instruction(C.SYSTEM_PROGRAM, struct.pack("<IQQ", 0, rent, MINT_SPACE) + bytes(C.TOKEN_PROGRAM),
                             [AccountMeta(admin.pubkey(), True, True), AccountMeta(mint, True, True)])
        init = Instruction(C.TOKEN_PROGRAM, bytes([20, 6]) + bytes(faucet.pubkey()) + b"\x00",   # InitializeMint2, 6 decimals, no freeze
                           [AccountMeta(mint, False, True)])
        meta = C.create_metadata_v3(mint, faucet.pubkey(), admin.pubkey(), "Pally USDC", "pUSDC", URI)
        print("mint pUSDC", rpc.send([create, init, meta], admin, [mint_kp, faucet]))

    # program config
    if rpc.call("getAccountInfo", [str(C.CONFIG), {"encoding": "base64"}])["value"] is None:
        print("initialize", rpc.send([C.ix("initialize", {"admin": admin.pubkey(), "collateral_mint": mint},
                                           keeper.pubkey(), treasury.pubkey())], admin))
    else:
        print("config exists", C.CONFIG)

    # treasury pUSDC account
    print("treasury ata", rpc.send([C.create_ata_idempotent(admin.pubkey(), treasury.pubkey(), mint)], admin))

    # Pally House market maker: SOL for fees/rent, 1000 pUSDC, and TVL headroom for its quotes
    house = keypair("pally-house.json")
    if rpc.balance(house.pubkey()) < 250_000_000:
        print("fund house SOL", rpc.send([C.sol_transfer(admin.pubkey(), house.pubkey(), 500_000_000)], admin))
    hata = C.ata(house.pubkey(), mint)
    have = rpc.call("getAccountInfo", [str(hata), {"encoding": "base64"}])["value"]
    if have is None or int(rpc.call("getTokenAccountBalance", [str(hata)])["value"]["amount"]) < 500_000_000:
        print("fund house pUSDC", rpc.send([C.create_ata_idempotent(faucet.pubkey(), house.pubkey(), mint),
                                             C.mint_to(mint, hata, faucet.pubkey(), 1_000_000_000)], faucet))
    print("caps $20 / TVL $2000", rpc.send([C.ix("set_caps", {"admin": admin.pubkey()}, 20_000_000, 2_000_000_000)], admin))

    set_env(LEV_MINT=str(mint), LEV_TREASURY=str(treasury.pubkey()), LEV_KEEPER_KEY=str(KEYS / "pally-keeper.json"),
            LEV_HOUSE=str(house.pubkey()), LEV_HOUSE_KEY=str(KEYS / "pally-house.json"))
    print("done. admin SOL left:", rpc.balance(admin.pubkey()) / 1e9)


if __name__ == "__main__":
    main()
