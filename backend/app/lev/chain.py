"""Solana plumbing for the pally_leverage program (devnet): IDL-driven instructions, PDAs, account/event decoding,
transaction sending. Discriminators and account flags come from the program's IDL."""
from __future__ import annotations

import base64
import hashlib
import json
import struct
import time
from pathlib import Path
from typing import Any

import httpx
from solders.hash import Hash
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import Transaction

from ..config import settings

IDL = json.loads((Path(__file__).parent / "idl.json").read_text())
PROGRAM_ID = Pubkey.from_string(settings.LEV_PROGRAM_ID)
TOKEN_PROGRAM = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
ATA_PROGRAM = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
SYSTEM_PROGRAM = Pubkey.from_string("11111111111111111111111111111111")
METADATA_PROGRAM = Pubkey.from_string("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s")
RENT_SYSVAR = Pubkey.from_string("SysvarRent111111111111111111111111111111111")
SIDE = {"long": 0, "short": 1}
REASON = {"band_touched": 0, "resolved": 1, "expired": 2, "mutual": 3}
STATE = ["open", "matched", "settled", "cancelled"]
CONTRACT_DISC = hashlib.sha256(b"account:Contract").digest()[:8]
EVENT_DISC = {hashlib.sha256(f"event:{e['name']}".encode()).digest()[:8]: e["name"] for e in IDL["events"]}


def load_keypair(path_or_json: str) -> Keypair:
    raw = path_or_json.strip()
    data = json.loads(raw if raw.startswith("[") else Path(raw).expanduser().read_text())
    return Keypair.from_bytes(bytes(data))


# ---------------------------------------------------------------- PDAs
def pda(*seeds: bytes, program: Pubkey = PROGRAM_ID) -> Pubkey:
    return Pubkey.find_program_address(list(seeds), program)[0]


CONFIG = pda(b"config")
AUTHORITY = pda(b"authority")


def contract_pda(maker: Pubkey, nonce: int) -> Pubkey:
    return pda(b"contract", bytes(maker), struct.pack("<Q", nonce))


def vault_pda(contract: Pubkey) -> Pubkey:
    return pda(b"vault", bytes(contract))


def ata(owner: Pubkey, mint: Pubkey) -> Pubkey:
    return pda(bytes(owner), bytes(TOKEN_PROGRAM), bytes(mint), program=ATA_PROGRAM)


# ---------------------------------------------------------------- instructions
def _enc(t: Any, v: Any) -> bytes:
    if t == "u8":
        return struct.pack("<B", v)
    if t == "u16":
        return struct.pack("<H", v)
    if t == "u64":
        return struct.pack("<Q", v)
    if t == "i64":
        return struct.pack("<q", v)
    if t == "bool":
        return b"\x01" if v else b"\x00"
    if t == "pubkey":
        return bytes(v)
    if isinstance(t, dict) and "defined" in t:          # our enums are fieldless: one byte, the variant index
        return struct.pack("<B", v)
    raise ValueError(f"unsupported arg type {t}")


def ix(name: str, accounts: dict[str, Pubkey], *args: Any) -> Instruction:
    spec = next(i for i in IDL["instructions"] if i["name"] == name)
    data = bytes(spec["discriminator"]) + b"".join(_enc(a["type"], v) for a, v in zip(spec["args"], args))
    metas = []
    for a in spec["accounts"]:
        key = accounts.get(a["name"])
        if key is None and a.get("address"):
            key = Pubkey.from_string(a["address"])
        if key is None:
            key = {"config": CONFIG, "authority": AUTHORITY}.get(a["name"])
        if key is None:
            raise ValueError(f"{name}: missing account {a['name']}")
        metas.append(AccountMeta(key, bool(a.get("signer")), bool(a.get("writable"))))
    return Instruction(PROGRAM_ID, data, metas)


def create_ata_idempotent(payer: Pubkey, owner: Pubkey, mint: Pubkey) -> Instruction:
    return Instruction(ATA_PROGRAM, bytes([1]), [
        AccountMeta(payer, True, True), AccountMeta(ata(owner, mint), False, True), AccountMeta(owner, False, False),
        AccountMeta(mint, False, False), AccountMeta(SYSTEM_PROGRAM, False, False), AccountMeta(TOKEN_PROGRAM, False, False)])


def mint_to(mint: Pubkey, dest: Pubkey, authority: Pubkey, amount: int) -> Instruction:
    return Instruction(TOKEN_PROGRAM, bytes([7]) + struct.pack("<Q", amount), [
        AccountMeta(mint, False, True), AccountMeta(dest, False, True), AccountMeta(authority, True, False)])


def sol_transfer(src: Pubkey, dst: Pubkey, lamports: int) -> Instruction:
    return Instruction(SYSTEM_PROGRAM, struct.pack("<IQ", 2, lamports), [AccountMeta(src, True, True), AccountMeta(dst, False, True)])


def _borsh_str(s: str) -> bytes:
    b = s.encode()
    return struct.pack("<I", len(b)) + b


def create_metadata_v3(mint: Pubkey, mint_authority: Pubkey, payer: Pubkey, name: str, symbol: str, uri: str) -> Instruction:
    """Metaplex Token Metadata CreateMetadataAccountV3 (so wallets show the token's name and symbol)."""
    metadata = pda(b"metadata", bytes(METADATA_PROGRAM), bytes(mint), program=METADATA_PROGRAM)
    data = (bytes([33]) + _borsh_str(name) + _borsh_str(symbol) + _borsh_str(uri) + struct.pack("<H", 0)
            + b"\x00" + b"\x00" + b"\x00"       # creators, collection, uses: None
            + b"\x01"                           # is_mutable
            + b"\x00")                          # collection_details: None
    return Instruction(METADATA_PROGRAM, data, [
        AccountMeta(metadata, False, True), AccountMeta(mint, False, False), AccountMeta(mint_authority, True, False),
        AccountMeta(payer, True, True), AccountMeta(mint_authority, True, False), AccountMeta(SYSTEM_PROGRAM, False, False),
        AccountMeta(RENT_SYSVAR, False, False)])


# ---------------------------------------------------------------- decoding
class Reader:
    def __init__(self, b: bytes, off: int = 0):
        self.b, self.o = b, off

    def take(self, n: int) -> bytes:
        v = self.b[self.o:self.o + n]
        self.o += n
        return v

    def u8(self) -> int:
        return self.take(1)[0]

    def u16(self) -> int:
        return struct.unpack("<H", self.take(2))[0]

    def u64(self) -> int:
        return struct.unpack("<Q", self.take(8))[0]

    def i64(self) -> int:
        return struct.unpack("<q", self.take(8))[0]

    def pk(self) -> str:
        return str(Pubkey.from_bytes(self.take(32)))


def decode_contract(data: bytes) -> dict | None:
    if data[:8] != CONTRACT_DISC:
        return None
    r = Reader(data, 8)
    d: dict[str, Any] = {"maker": r.pk()}
    d["taker"] = r.pk() if r.u8() == 1 else None
    d.update(nonce=r.u64(), maker_side="long" if r.u8() == 0 else "short", market_ledger=r.pk(), yes_mint=r.pk(),
             entry_bps=r.u16(), leverage=r.u8(), contracts=r.u64(), maker_margin=r.u64(), taker_margin=r.u64(),
             lower_bps=r.u16(), upper_bps=r.u16(), offer_expiry_ts=r.i64(), expiry_ts=r.i64(), state=STATE[r.u8()])
    return d


def decode_events(logs: list[str]) -> list[tuple[str, dict]]:
    out = []
    for line in logs or []:
        if not line.startswith("Program data: "):
            continue
        try:
            raw = base64.b64decode(line[len("Program data: "):])
        except ValueError:
            continue
        name = EVENT_DISC.get(raw[:8])
        if not name:
            continue
        r = Reader(raw, 8)
        if name == "OfferCreated":
            ev = dict(contract=r.pk(), maker=r.pk(), maker_side="long" if r.u8() == 0 else "short", market_ledger=r.pk(),
                      entry_bps=r.u16(), leverage=r.u8(), contracts=r.u64(), maker_margin=r.u64(), taker_margin=r.u64(),
                      lower_bps=r.u16(), upper_bps=r.u16(), offer_expiry_ts=r.i64(), expiry_ts=r.i64())
        elif name == "OfferAccepted":
            ev = dict(contract=r.pk(), taker=r.pk())
        elif name == "OfferCancelled":
            ev = dict(contract=r.pk(), by=r.pk(), refunded=r.u64())
        else:
            ev = dict(contract=r.pk(), price_bps=r.u16(), reason=list(REASON)[r.u8()], long_payout=r.u64(), short_payout=r.u64(), dust=r.u64())
        out.append((name, ev))
    return out


# ---------------------------------------------------------------- RPC
class Rpc:
    def __init__(self, url: str | None = None):
        self.url = url or settings.LEV_RPC_URL
        self.c = httpx.Client(timeout=30)

    def call(self, method: str, params: list) -> Any:
        for attempt in range(4):
            r = self.c.post(self.url, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
            if r.status_code == 429:
                time.sleep(1 + attempt)
                continue
            j = r.json()
            if "error" in j:
                raise RuntimeError(f"{method}: {j['error']}")
            return j["result"]
        raise RuntimeError(f"{method}: rate limited")

    def send(self, ixs: list[Instruction], payer: Keypair, signers: list[Keypair] | None = None, confirm: bool = True) -> str:
        bh = Hash.from_string(self.call("getLatestBlockhash", [{"commitment": "confirmed"}])["value"]["blockhash"])
        msg = Message.new_with_blockhash(ixs, payer.pubkey(), bh)
        keys = [payer] + [s for s in (signers or []) if s.pubkey() != payer.pubkey()]
        tx = Transaction(keys, msg, bh)
        sig = self.call("sendTransaction", [base64.b64encode(bytes(tx)).decode(), {"encoding": "base64", "preflightCommitment": "confirmed"}])
        if confirm:
            for _ in range(60):
                st = self.call("getSignatureStatuses", [[sig]])["value"][0]
                if st and st.get("err"):
                    raise RuntimeError(f"tx {sig} failed: {st['err']}")
                if st and st.get("confirmationStatus") in ("confirmed", "finalized"):
                    break
                time.sleep(1)
        return sig

    def contracts(self) -> list[tuple[str, dict]]:
        res = self.call("getProgramAccounts", [str(PROGRAM_ID), {"encoding": "base64",
                         "filters": [{"memcmp": {"offset": 0, "bytes": base64.b64encode(CONTRACT_DISC).decode(), "encoding": "base64"}}]}])
        out = []
        for a in res:
            d = decode_contract(base64.b64decode(a["account"]["data"][0]))
            if d:
                out.append((a["pubkey"], d))
        return out

    def balance(self, pk: Pubkey) -> int:
        return self.call("getBalance", [str(pk)])["value"]


def unsigned_tx(rpc: Rpc, ixs: list[Instruction], payer: Pubkey) -> str:
    """Base64 legacy transaction for a browser wallet to sign (fee payer = the user)."""
    bh = Hash.from_string(rpc.call("getLatestBlockhash", [{"commitment": "confirmed"}])["value"]["blockhash"])
    return base64.b64encode(bytes(Transaction.new_unsigned(Message.new_with_blockhash(ixs, payer, bh)))).decode()


def get_contract(rpc: Rpc, pk: str) -> dict | None:
    v = rpc.call("getAccountInfo", [pk, {"encoding": "base64", "commitment": "confirmed"}])["value"]
    if not v or v["owner"] != str(PROGRAM_ID):
        return None
    return decode_contract(base64.b64decode(v["data"][0]))
