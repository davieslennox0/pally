"""Withdraw: move USDC, CASH or SOL from the user's wallet to any Solana address (mainnet).

The server only builds the unsigned transfer and relays it once the user's own wallet has signed it.
It never holds or signs with user keys. Withdrawals are not gated by the trading flag: it's the user's money."""
from __future__ import annotations

import base64
import struct

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from solders.hash import Hash
from solders.instruction import AccountMeta, Instruction
from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import Transaction

from ..adapters.world import CASH_MINT
from ..adapters.world_chain import world_chain
from ..deps import current_user, valid_wallet
from ..models import User
from ..ratelimit import check

router = APIRouter(prefix="/api/wallet", tags=["wallet"])

USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
MINTS = {"usdc": USDC_MINT, "cash": CASH_MINT}
ATA_PROGRAM = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
SYSTEM_PROGRAM = Pubkey.from_string("11111111111111111111111111111111")
SOL_RESERVE = 0.003   # left behind for fees and rent so the wallet keeps working


def _ata(owner: Pubkey, mint: Pubkey, program: Pubkey) -> Pubkey:
    return Pubkey.find_program_address([bytes(owner), bytes(program), bytes(mint)], ATA_PROGRAM)[0]


class BuildIn(BaseModel):
    token: str = Field(pattern="^(usdc|cash|sol)$")
    to: str = Field(min_length=32, max_length=44)
    amount: float = Field(gt=0, le=10_000_000)


@router.post("/withdraw")
async def build_withdraw(body: BuildIn, user: User = Depends(current_user)) -> dict:
    """Unsigned transfer, fee payer = the user. Recipient token account is created if missing (user pays rent)."""
    if not valid_wallet(body.to):
        raise HTTPException(400, "That isn't a Solana address.")
    if body.to == user.wallet:
        raise HTTPException(400, "That's your own wallet.")
    check(f"wd:{user.id}", 20, 60)
    owner, to = Pubkey.from_string(user.wallet), Pubkey.from_string(body.to)

    if body.token == "sol":
        bal = (await world_chain.rpc("getBalance", [user.wallet]))["value"] / 1e9
        if body.amount > bal - SOL_RESERVE:
            raise HTTPException(400, f"You can send up to {max(0.0, bal - SOL_RESERVE):.4f} SOL (a little stays for fees).")
        ixs = [Instruction(SYSTEM_PROGRAM, struct.pack("<IQ", 2, round(body.amount * 1e9)),
                           [AccountMeta(owner, True, True), AccountMeta(to, False, True)])]
    else:
        mint_s = MINTS[body.token]
        accts = (await world_chain.rpc("getTokenAccountsByOwner", [user.wallet, {"mint": mint_s}, {"encoding": "jsonParsed"}]))["value"]
        if not accts:
            raise HTTPException(400, f"No {body.token.upper()} in this wallet.")
        src = max(accts, key=lambda a: int(a["account"]["data"]["parsed"]["info"]["tokenAmount"]["amount"]))
        info = src["account"]["data"]["parsed"]["info"]["tokenAmount"]
        dec, have = int(info["decimals"]), int(info["amount"])
        raw = round(body.amount * 10 ** dec)
        if raw > have:
            raise HTTPException(400, f"You have {have / 10 ** dec:.2f} {body.token.upper()}.")
        sol = (await world_chain.rpc("getBalance", [user.wallet]))["value"]
        if sol < 5_000 + 2_100_000:   # fee + rent if the recipient has no token account yet
            raise HTTPException(400, "You need a little SOL (about 0.003) to pay the network fee.")
        program, mint = Pubkey.from_string(src["account"]["owner"]), Pubkey.from_string(mint_s)
        dest = _ata(to, mint, program)
        ixs = [
            Instruction(ATA_PROGRAM, bytes([1]), [   # create recipient account if missing (idempotent)
                AccountMeta(owner, True, True), AccountMeta(dest, False, True), AccountMeta(to, False, False),
                AccountMeta(mint, False, False), AccountMeta(SYSTEM_PROGRAM, False, False), AccountMeta(program, False, False)]),
            Instruction(program, bytes([12]) + struct.pack("<QB", raw, dec), [   # TransferChecked
                AccountMeta(Pubkey.from_string(src["pubkey"]), False, True), AccountMeta(mint, False, False),
                AccountMeta(dest, False, True), AccountMeta(owner, True, False)]),
        ]
    bh = Hash.from_string((await world_chain.rpc("getLatestBlockhash", [{"commitment": "confirmed"}]))["value"]["blockhash"])
    tx = Transaction.new_unsigned(Message.new_with_blockhash(ixs, owner, bh))
    return {"transaction": base64.b64encode(bytes(tx)).decode()}


class SendIn(BaseModel):
    transaction: str = Field(max_length=4000)


@router.post("/send")
async def send_withdraw(body: SendIn, user: User = Depends(current_user)) -> dict:
    """Relays a withdrawal the user's wallet signed. Only transactions paid and signed by the user's own wallet."""
    check(f"wds:{user.id}", 20, 60)
    try:
        tx = Transaction.from_bytes(base64.b64decode(body.transaction))
    except Exception:
        raise HTTPException(400, "That transaction couldn't be read.")
    if str(tx.message.account_keys[0]) != user.wallet:
        raise HTTPException(400, "This transaction isn't paid by your wallet.")
    try:
        tx.verify()
    except Exception:
        raise HTTPException(400, "This transaction isn't signed by your wallet.")
    try:
        sig = await world_chain.rpc("sendTransaction", [body.transaction, {"encoding": "base64", "maxRetries": 3}])
    except RuntimeError as e:
        msg = str(e)
        raise HTTPException(400, "Not enough balance for this transfer." if "insufficient" in msg.lower() else "The network rejected this transfer.")
    return {"signature": sig}
