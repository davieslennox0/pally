"""World markets read straight from Solana (public chain data, no API access).

ADAPTER=world_chain. Same interface as world.py / dflow.py.

- Discovery: recent transactions on World's `prediCt` program (Helius RPC). Every account a
  prediCt instruction touches is a candidate; Market accounts are the ones owned by prediCt,
  320 bytes, discriminator dbbed53700e3c69a (layout: ~/ref world-xyz-research docs/reference.md).
- Market account: 40 collateral (CASH) · 72 YES mint · 104 NO mint · 136 vault · start/end ms.
  Closed markets are torn down on-chain, so an existing account = open or awaiting payout.
- Titles: Token-2022 tokenMetadata on the YES/NO mints ("BTC Up" / "BTC Down",
  "ARG vs EGY: ARG wins (YES)").
- Prices: LAST TRADED, from token-balance deltas in fills (CASH per outcome token). Not a quote.
- Up/Down price-to-beat: the Pyth price published at or just before market open, decoded from
  the Pyth push-oracle update transactions on Solana. Live price: the Pyth account now.
"""
from __future__ import annotations

import asyncio
import base64
import logging
import re
import struct
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from ..config import settings
from .base import Market, Outcome
from .world import CASH_MINT, PREDICT_PROGRAM, _category

log = logging.getLogger("pally.world_chain")

MARKET_DISC = bytes.fromhex("dbbed53700e3c69a")
MARKET_SIZE = 320
TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
OPERATOR = "DDucv2DeUsTsg1rfAcWAnUSUVpqfdHEzxX66ARB2JYVg"

# Pyth push-oracle price accounts (PriceUpdateV2, shard 0) and feed ids.
PYTH = {
    "BTC": ("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo", "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43"),
    "ETH": ("42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC", "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace"),
    "SOL": ("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE", "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"),
}

_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58encode(b: bytes) -> str:
    n = int.from_bytes(b, "big")
    out = ""
    while n:
        n, r = divmod(n, 58)
        out = _B58[r] + out
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + out


def b58decode(s: str) -> bytes:
    n = 0
    for ch in s:
        n = n * 58 + _B58.index(ch)
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    return b"\0" * (len(s) - len(s.lstrip("1"))) + raw


def _iso_ms(ms: int | None) -> str | None:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat() if ms else None


def decode_market(data: bytes) -> dict[str, Any] | None:
    if len(data) < 274 or data[:8] != MARKET_DISC:
        return None
    pk = lambda o: b58encode(data[o:o + 32])  # noqa: E731
    # start/end (u64 ms) live at offsets 258/266 on time-boxed markets; sports/long-dated markets leave them zero.
    start_ms = end_ms = None
    if len(data) >= 274:
        st, en = struct.unpack_from("<QQ", data, 258)
        if 1_600_000_000_000 <= st < en <= 2_600_000_000_000 and en - st <= 400 * 86400 * 1000:
            start_ms, end_ms = st, en
    return {"creator": pk(8), "collateral": pk(40), "yes_mint": pk(72), "no_mint": pk(104), "vault": pk(136),
            "start_ms": start_ms, "end_ms": end_ms}


def scan_pyth_message(data: bytes, feed_id: bytes) -> tuple[float, int] | None:
    """Find a Pythnet PriceFeedMessage (type 0, big-endian) for `feed_id` inside instruction data."""
    i = data.find(b"\x00" + feed_id)
    if i < 0 or len(data) < i + 1 + 32 + 8 + 8 + 4 + 8:
        return None
    o = i + 33
    price, _conf, expo, publish = struct.unpack_from(">qQiq", data, o)
    return price * 10 ** expo, publish


LEAGUES = {
    "nfl": "NFL", "nba": "NBA", "nhl": "NHL", "mlb": "MLB", "wnba": "WNBA", "mls": "MLS",
    "ncaafb": "College Football", "ncaambb": "College Basketball", "ncaab": "College Basketball", "cfb": "College Football",
    "epl": "Premier League", "ligue1": "Ligue 1", "lig": "LaLiga", "laliga": "LaLiga", "seriea": "Serie A", "bundesliga": "Bundesliga",
    "ucl": "Champions League", "uel": "Europa League", "efl": "Championship", "wc26": "World Cup 2026",
    "wimbledon": "Tennis", "tennis": "Tennis", "flags": "International", "ufc": "UFC", "f1": "F1", "golf": "Golf",
    # World's generic sport icons (img/<sport>.png) are used for its US league lines.
    "hockey": "NHL", "football": "NFL", "americanfootball": "NFL", "basketball": "NBA", "baseball": "MLB", "soccer": "Soccer",
}
SEG_CATEGORY = {"politics": "politics", "elections": "politics", "companies": "economy", "economy": "economy", "economics": "economy", "finance": "economy", "macro": "economy",
                "music": "culture", "movie": "culture", "movies": "culture", "tv": "culture", "awards": "culture",
                "btc": "crypto", "eth": "crypto", "sol": "crypto", "crypto": "crypto"}
_SPORT_NAME = re.compile(r"(\b(over|under) \d)|(\bwin by more than\b)|(\btotal (goals|points|runs)\b)|(^[A-Z]{2,4}@[A-Z]{2,4})|(\bwins (W[CMW]|US|AO|RG|AD)\d*)|(^draw\b)|\bvs\b", re.I)


def _img_key(image: str | None) -> str:
    if not image:
        return ""
    path = image.split("://", 1)[-1].split("/", 1)[-1].lower()
    parts = [x for x in path.split("/") if x]
    return parts[0] if len(parts) > 1 and parts[0] != "img" else (parts[-1].rsplit(".", 1)[0] if parts else "")


def league_of(image: str | None) -> str | None:
    """`m.world.xyz/nhl/cfla.png` -> NHL; `/img/hockey.png` -> NHL; `/lig/x.png` -> LaLiga; unknown sport code -> Other."""
    key = _img_key(image)
    if not key or key in SEG_CATEGORY:
        return None
    return LEAGUES.get(key, "Other")


def category_of(image: str | None, question: str) -> str:
    key = _img_key(image)
    if key in SEG_CATEGORY:
        return SEG_CATEGORY[key]
    if key in LEAGUES or _SPORT_NAME.search(question):
        return "sports"
    cat = _category({"title": question})
    if cat == "other" and re.search(r"\b(election|nomination|president|minister|senate|parliament)\b", question, re.I):
        return "politics"
    return "economy" if cat == "other" else cat


class _Rpc:
    def __init__(self) -> None:
        self._sem = asyncio.Semaphore(6)
        self._client: httpx.AsyncClient | None = None

    async def __call__(self, method: str, params: list) -> Any:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=30)
        async with self._sem:
            for attempt in range(4):
                r = await self._client.post(settings.SOLANA_RPC_URL, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
                if r.status_code == 429:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                j = r.json()
                if "error" in j:
                    raise RuntimeError(f"{method}: {j['error']}")
                return j["result"]
        raise RuntimeError(f"{method}: rate limited")


class WorldChainAdapter:
    venue = "world"

    def __init__(self) -> None:
        self.rpc = _Rpc()
        self._tx: dict[str, dict] = {}            # signature -> reduced tx (cached forever, small)
        self._not_market: set[str] = set()
        self._markets: dict[str, dict] = {}       # market address -> decoded + metadata
        self._last: dict[str, tuple[float, int]] = {}   # outcome mint -> (price, block_time)
        self._vol: dict[str, float] = {}          # market -> CASH volume seen
        self._ptb: dict[str, tuple[float, int]] = {}    # market -> (pyth price, publish_time)
        self._pyth_hist: dict[str, list[tuple[int, float]]] = {}   # sym -> [(publish_time, price)] observed
        self.pyth_live: dict[str, dict] = {}
        self.ptb_store = None
        self.uri_cache: dict[str, dict] = {}
        self.quotes: dict[str, tuple[float | None, float | None, float]] = {}   # yes mint -> (yes buy price, no buy price, ts)   # yes mint -> {question, image, rules} from the metadata json    # callable(market_id, price, publish_time) set by the indexer to persist once
        self._refreshed = 0.0
        self._scanned = 0.0
        self._all: dict[str, dict] = {}           # every open market account (decoded, no metadata)
        self._active: set[str] = set()            # markets seen in recent fills
        self._priced: set[str] = set()            # signatures already counted for price/volume
        self._http: httpx.AsyncClient | None = None
        # Time budgets (seconds). Serverless keeps them short; the VPS indexer raises them.
        self.budget = {"uri": 4.0, "tx_first": 8.0, "tx": 4.0, "uri_batch": 160, "meta_batch": 400}
        self._lock = asyncio.Lock()

    # ---------------------------------------------------------------- discovery
    async def _reduce_tx(self, sig: str) -> dict | None:
        if sig in self._tx:
            return self._tx[sig]
        tx = await self.rpc("getTransaction", [sig, {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 1}])
        if not tx or tx["meta"].get("err"):
            self._tx[sig] = {}
            return None
        msg = tx["transaction"]["message"]
        ixs = list(msg["instructions"]) + [i for g in tx["meta"].get("innerInstructions") or [] for i in g["instructions"]]
        accts = {a for ix in ixs if ix.get("programId") == PREDICT_PROGRAM for a in ix.get("accounts", [])}
        signers = [k["pubkey"] for k in msg["accountKeys"] if k.get("signer")]
        deltas: dict[tuple[str, str], float] = {}
        for sign, key in ((-1, "preTokenBalances"), (1, "postTokenBalances")):
            for b in tx["meta"].get(key) or []:
                amt = float(b["uiTokenAmount"].get("uiAmountString") or 0)
                k = (b.get("owner") or "", b["mint"])
                deltas[k] = deltas.get(k, 0.0) + sign * amt
        red = {"sig": sig, "t": tx.get("blockTime") or 0, "accts": accts, "signers": signers,
               "deltas": {k: v for k, v in deltas.items() if abs(v) > 1e-9}}
        self._tx[sig] = red
        return red

    async def refresh(self) -> None:
        """Fast path: one program scan + metadata for live markets + Pyth. Then a background tx scan."""
        async with self._lock:
            if time.monotonic() - self._refreshed < 15:
                return
            if time.monotonic() - self._scanned > 120 or not self._all:
                await self._scan_accounts()
            now = time.time() * 1000
            live = [a for a, m in self._all.items() if m.get("start_ms") and m["start_ms"] <= now < (m.get("end_ms") or 0)]
            await self._load_markets(live + list(self._active))
            for a in list(self._markets):
                if a not in self._all:
                    self._markets.pop(a, None)     # torn down on-chain = settled
            # Sports / politics / long-dated markets (no time box): token metadata in batches.
            rest = [a for a, m in self._all.items() if not m.get("start_ms") and a not in self._markets]
            if rest:
                await self._load_markets(rest[: int(self.budget["meta_batch"])], fetch_uri=False)
            # Their metadata json (question, rules, league image), a bounded batch per refresh;
            # markets with recent trades first.
            pending = [m for m in self._markets.values() if not m.get("uri_loaded") and not self.updown_asset(m)]
            pending.sort(key=lambda m: m["yes_mint"] not in self._last)
            if pending:
                sem = asyncio.Semaphore(16)

                async def one(m: dict) -> None:
                    async with sem:
                        await self._load_uri(m)
                try:
                    await asyncio.wait_for(asyncio.gather(*(one(m) for m in pending[: int(self.budget["uri_batch"])])), timeout=self.budget["uri"])
                except asyncio.TimeoutError:
                    pass
            await self.sample_pyth()
            await self._load_ptb(scan=False)
            # Prices come from recent fills. Serverless platforms pause work after the response, so
            # the scan runs in-request, time-boxed; reduced txs are cached, so later scans are cheap.
            first = not self._priced
            try:
                await asyncio.wait_for(self._tx_scan(80 if first else 50), timeout=self.budget["tx_first"] if first else self.budget["tx"])
            except asyncio.TimeoutError:
                log.info("tx scan timed out; continuing next refresh")
            self._refreshed = time.monotonic()

    async def _scan_accounts(self) -> None:
        """Every open World market in one call: prediCt accounts of 320 bytes (settled ones are closed)."""
        res = await self.rpc("getProgramAccounts", [PREDICT_PROGRAM, {
            "encoding": "base64", "filters": [{"dataSize": MARKET_SIZE}],
            "dataSlice": {"offset": 0, "length": 274}}])
        allm: dict[str, dict] = {}
        for acc in res:
            m = decode_market(base64.b64decode(acc["account"]["data"][0]))
            if m and m["collateral"] == CASH_MINT:
                allm[acc["pubkey"]] = m
        self._all = allm
        self._scanned = time.monotonic()

    async def _tx_scan(self, limit: int = 150) -> None:
        """Recent fills: last-traded prices, and which stamp-less (sports/long-dated) markets are active."""
        try:
            sigs = await self.rpc("getSignaturesForAddress", [PREDICT_PROGRAM, {"limit": limit}])
            txs = await asyncio.gather(*(self._reduce_tx(s["signature"]) for s in sigs if not s.get("err")), return_exceptions=True)
            txs = [t for t in txs if isinstance(t, dict) and t]
            active = {a for t in txs for a in t["accts"] if a in self._all}
            new = active - set(self._markets)
            self._active |= active
            if new:
                await self._load_markets(list(new))
            self._price_from([t for t in txs if t["sig"] not in self._priced])
            self._priced.update(t["sig"] for t in txs)
            await self._load_ptb(scan=True)
        except Exception as e:  # noqa: BLE001
            log.warning("tx scan failed: %s", e)

    async def _load_markets(self, addrs: list[str], fetch_uri: bool = True) -> None:
        new = {a: dict(self._all[a]) for a in addrs if a in self._all and a not in self._markets}
        if not new:
            return
        mints = [x for m in new.values() for x in (m["yes_mint"], m["no_mint"])]
        meta: dict[str, dict] = {}
        for i in range(0, len(mints), 100):
            chunk = mints[i:i + 100]
            vals = (await self.rpc("getMultipleAccounts", [chunk, {"encoding": "jsonParsed"}]))["value"]
            for mint, v in zip(chunk, vals):
                info = ((v or {}).get("data") or {}).get("parsed", {}).get("info", {}) if isinstance((v or {}).get("data"), dict) else {}
                tm = next((e.get("state", {}) for e in info.get("extensions", []) if e.get("extension") == "tokenMetadata"), {})
                meta[mint] = {"name": tm.get("name"), "symbol": tm.get("symbol"), "uri": tm.get("uri")}
        for a, m in new.items():
            m["yes_meta"], m["no_meta"] = meta.get(m["yes_mint"], {}), meta.get(m["no_mint"], {})
        if fetch_uri:
            await asyncio.gather(*(self._load_uri(m) for m in new.values() if not self.updown_asset(m)))
        self._markets.update(new)

    async def _load_uri(self, m: dict) -> None:
        """Off-chain metadata json (m.world.xyz/<mint>): question, rules, image. Skipped on 404."""
        if m.get("uri_loaded"):
            return
        hit = self.uri_cache.get(m["yes_mint"])
        if hit:
            m.update(hit)
            m["uri_loaded"] = True
            return
        m["uri_loaded"] = True
        uri = (m.get("yes_meta") or {}).get("uri")
        if not uri or not uri.startswith("https://"):
            return
        try:
            if self._http is None:
                self._http = httpx.AsyncClient(timeout=8, limits=httpx.Limits(max_connections=20))
            r = await self._http.get(uri)
            if r.status_code == 200:
                j = r.json()
                m["rules"], m["image"] = j.get("description"), j.get("image")
                q = re.search(r'answer to "([^"]+)"', j.get("description") or "") or re.search(r'"([^"]+)"', j.get("description") or "")
                if q:
                    m["question"] = q.group(1).strip()
                self.uri_cache[m["yes_mint"]] = {k: m.get(k) for k in ("question", "image", "rules") if m.get(k)}
        except (httpx.HTTPError, ValueError):
            pass

    def _price_from(self, txs: list[dict]) -> None:
        by_mint = {}
        for a, m in self._markets.items():
            by_mint[m["yes_mint"]] = (a, "YES")
            by_mint[m["no_mint"]] = (a, "NO")
        for t in sorted(txs, key=lambda t: t["t"]):
            owners: dict[str, dict[str, float]] = {}
            for (owner, mint), d in t["deltas"].items():
                owners.setdefault(owner, {})[mint] = d
            # Prefer the signer's own fill, then any other party that swapped CASH for an outcome token.
            order = sorted(owners, key=lambda o: o not in t["signers"])
            for o in order:
                ds = owners[o]
                dc = ds.get(CASH_MINT, 0.0)
                for mint, dt in ds.items():
                    if mint not in by_mint or dc == 0 or (dc > 0) == (dt > 0):
                        continue
                    p = abs(dc) / abs(dt)
                    if not 0 < p < 1.2:
                        continue
                    market, side = by_mint[mint]
                    yes_p = min(max(p if side == "YES" else 1 - p, 0.0), 1.0)
                    m = self._markets[market]
                    self._last[m["yes_mint"]] = (round(yes_p, 4), t["t"])
                    self._last[m["no_mint"]] = (round(1 - yes_p, 4), t["t"])
                    self._vol[market] = self._vol.get(market, 0.0) + abs(dc)
                    break
                else:
                    continue
                break

    # ---------------------------------------------------------------- Pyth
    @staticmethod
    def updown_asset(m: dict) -> str | None:
        sym = (m.get("yes_meta") or {}).get("symbol") or ""
        name = (m.get("yes_meta") or {}).get("name") or ""
        if sym.endswith("-UP") or name.endswith(" Up"):
            return (sym.split("-")[0] or name.split()[0]).upper()
        return None

    async def sample_pyth(self) -> None:
        """Record the on-chain Pyth state. The newest observed update published at or before a
        market's open is exactly the price in force at open."""
        self.pyth_live = await self.pyth_now()
        for sym, v in self.pyth_live.items():
            h = self._pyth_hist.setdefault(sym, [])
            if not h or h[-1][0] != v["publish_time"]:
                h.append((v["publish_time"], v["price"]))
                del h[:-2000]

    async def pyth_now(self) -> dict[str, dict]:
        accts = [v[0] for v in PYTH.values()]
        vals = (await self.rpc("getMultipleAccounts", [accts, {"encoding": "base64"}]))["value"]
        out = {}
        for (sym, (_a, fid)), v in zip(PYTH.items(), vals):
            if not v:
                continue
            d = base64.b64decode(v["data"][0])
            o = 41 if d[40] == 1 else 42
            price, _c, expo, pt = struct.unpack_from("<qQiq", d, o + 32)
            out[sym] = {"price": price * 10 ** expo, "publish_time": pt, "source": "Pyth (Solana on-chain)"}
        return out

    async def _load_ptb(self, scan: bool = True) -> None:
        need: dict[str, list[tuple[str, int]]] = {}
        now = time.time()
        for a, m in self._markets.items():
            sym = self.updown_asset(m)
            if not (sym in PYTH and m.get("start_ms")) or a in self._ptb or m["start_ms"] / 1000 > now:
                continue
            start = m["start_ms"] // 1000
            prior = [x for x in self._pyth_hist.get(sym, []) if x[0] <= start]
            if prior:
                self._ptb[a] = (prior[-1][1], prior[-1][0])
                if self.ptb_store:
                    self.ptb_store(a, *self._ptb[a])
            else:
                need.setdefault(sym, []).append((a, start))
        if not scan:
            return
        for sym, items in need.items():
            acct, fid = PYTH[sym]
            earliest = min(s for _, s in items)
            sigs, before = [], None
            for _ in range(5):   # page back until we pass the earliest open
                page = await self.rpc("getSignaturesForAddress", [acct, {"limit": 200, **({"before": before} if before else {})}])
                if not page:
                    break
                sigs += [s for s in page if not s.get("err")]
                before = page[-1]["signature"]
                if (page[-1].get("blockTime") or 0) < earliest - 600:
                    break
            for a, start in items:
                cand = [s for s in sigs if (s.get("blockTime") or 0) <= start + 2]
                for s in cand[:12]:   # newest first; most are reads by DEXs, only updates carry the message
                    hit = await self._pyth_from_tx(s["signature"], bytes.fromhex(fid))
                    if hit and hit[1] <= start:
                        self._ptb[a] = hit
                        if self.ptb_store:
                            self.ptb_store(a, *hit)
                        break

    async def _pyth_from_tx(self, sig: str, fid: bytes) -> tuple[float, int] | None:
        tx = await self.rpc("getTransaction", [sig, {"encoding": "json", "maxSupportedTransactionVersion": 1}])
        if not tx:
            return None
        ixs = list(tx["transaction"]["message"]["instructions"]) + [i for g in tx["meta"].get("innerInstructions") or [] for i in g["instructions"]]
        for ix in ixs:
            try:
                hit = scan_pyth_message(b58decode(ix.get("data", "")), fid)
            except ValueError:
                continue
            if hit:
                return hit
        return None

    # ---------------------------------------------------------------- interface
    def _to_market(self, addr: str, m: dict) -> Market:
        ym, nm = m.get("yes_meta") or {}, m.get("no_meta") or {}
        yname, nname = ym.get("name") or "Yes", nm.get("name") or "No"
        sym = self.updown_asset(m)
        if sym:
            question = f"{sym} Up or Down"
        else:
            question = (m.get("question") or re.sub(r"\s*\((yes|YES|Yes)\)\s*$", "", yname).strip())
            if question.lower() in ("yes", "no", "draw", ""):
                question = (m.get("rules") or "").strip() or ""   # better nothing than a bare outcome label
        yl = "Up" if sym else "Yes"
        nl = "Down" if sym else "No"
        yp, np_ = self._last.get(m["yes_mint"]), self._last.get(m["no_mint"])
        qt = self.quotes.get(m["yes_mint"])
        quoted = bool(qt and time.time() - qt[2] < 180 and (qt[0] is not None or qt[1] is not None))
        if quoted:
            yp = (qt[0], int(qt[2])) if qt[0] is not None else yp
            np_ = (qt[1], int(qt[2])) if qt[1] is not None else np_
        end_ms, start_ms = m.get("end_ms"), m.get("start_ms")
        now_ms = time.time() * 1000
        open_ = (not end_ms or end_ms > now_ms) and (not start_ms or start_ms <= now_ms)
        ptb = self._ptb.get(addr)
        return Market(
            venue="world", id=addr, question=question, slug=None, image=m.get("image"),
            end_date=_iso_ms(end_ms), volume=round(self._vol.get(addr, 0.0), 2), volume_24h=0.0, liquidity=0.0,
            outcomes=[Outcome(yl, "YES", m["yes_mint"], yp[0] if yp else None),
                      Outcome(nl, "NO", m["no_mint"], np_[0] if np_ else None)],
            active=open_, closed=not open_, accepting_orders=open_,
            extra={
                "category": "crypto" if sym else category_of(m.get("image"), question),
                "league": None if sym else (league_of(m.get("image")) if category_of(m.get("image"), question) == "sports" else None),
                # Draw markets carry no match identity in World's metadata; they can't be shown meaningfully.
                "hidden": (not sym) and (question.lower().startswith("will this match end in a draw") or not question),
                "rules": m.get("rules"),
                "market_ledger": addr, "yes_mint": m["yes_mint"], "no_mint": m["no_mint"],
                "settlement_mint": CASH_MINT, "start_time": _iso_ms(m.get("start_ms")), "close_time": _iso_ms(end_ms),
                "price_kind": "quote" if quoted else "last_traded", "last_traded_at": (yp or np_ or (None, None))[1],
                "updown_asset": sym,
                "status": "live" if open_ else ("upcoming" if start_ms and start_ms > now_ms else "closing"),
                "price_to_beat": ptb[0] if ptb else None,
                "price_to_beat_time": ptb[1] if ptb else None,
                "price_to_beat_source": (f"Pyth @ window open (on-chain, published {datetime.fromtimestamp(ptb[1], tz=timezone.utc):%H:%M:%S} UTC)" if ptb
                                         else ("no Pyth feed configured" if sym and sym not in PYTH else None)),
                "live_price": (self.pyth_live.get(sym) or {}).get("price") if sym else None,
                "symbols": [ym.get("symbol"), nm.get("symbol")], "uri": ym.get("uri"),
            },
        )

    async def ensure_fresh(self) -> None:
        """First call waits for discovery; later calls serve the snapshot and refresh in the background."""
        if not self._refreshed:
            await self.refresh()
        elif time.monotonic() - self._refreshed > 15 and not self._lock.locked():
            task = asyncio.create_task(self.refresh())
            task.add_done_callback(lambda t: (not t.cancelled()) and t.exception() and log.warning("refresh failed: %s", t.exception()))

    async def live_prices(self) -> dict[str, dict]:
        if not self.pyth_live or time.time() - max(v["publish_time"] for v in self.pyth_live.values()) > 5:
            await self.sample_pyth()
        return self.pyth_live

    async def resolution(self, market_id: str) -> str | None:
        """YES / NO once World's operator has run determine_outcome on the market (u16 0 | 10000)."""
        sigs = await self.rpc("getSignaturesForAddress", [market_id, {"limit": 40}])
        for s in sigs:
            if s.get("err"):
                continue
            tx = await self.rpc("getTransaction", [s["signature"], {"encoding": "json", "maxSupportedTransactionVersion": 1}])
            if not tx:
                continue
            keys = tx["transaction"]["message"]["accountKeys"]
            keys = keys + (tx["meta"].get("loadedAddresses") or {}).get("writable", []) + (tx["meta"].get("loadedAddresses") or {}).get("readonly", [])
            ixs = list(tx["transaction"]["message"]["instructions"]) + [i for g in tx["meta"].get("innerInstructions") or [] for i in g["instructions"]]
            for ix in ixs:
                if keys[ix["programIdIndex"]] != PREDICT_PROGRAM:
                    continue
                d = b58decode(ix.get("data", ""))
                if len(d) == 10 and d[:2] == bytes.fromhex("1871") and keys[ix["accounts"][0]] == OPERATOR:
                    v = struct.unpack_from("<H", d, 8)[0]
                    return "YES" if v == 10000 else "NO" if v == 0 else None
        return None

    async def list_markets(self, category: str = "all", limit: int = 20, offset: int = 0) -> list[Market]:
        await self.ensure_fresh()
        ms = [self._to_market(a, m) for a, m in self._markets.items()]
        ms = [m for m in ms if m.accepting_orders and (m.extra["yes_mint"] and (m.question or "").strip())
              and (category in ("all", "", None) or m.extra["category"] == category)]
        # Up/Down first (closing soonest), then markets with recent trades, then the rest.
        ms.sort(key=lambda m: (m.extra["updown_asset"] is None, m.extra["last_traded_at"] is None,
                               m.end_date or "9999" if m.extra["updown_asset"] else "", -(m.extra["last_traded_at"] or 0)))
        page = ms[offset: offset + limit]
        # For the markets actually shown: full question/rules/image, and the last trade from each
        # market's own token history when the program-wide scan hasn't seen one (bounded).
        shown = [self._markets[m.id] for m in page]
        todo_uri = [x for x in shown if not self.updown_asset(x) and not x.get("uri_loaded")][:24]
        now = time.time()
        todo_px = [x for x in shown if x["yes_mint"] not in self._last and now - x.get("px_checked", 0) > 600][:16]
        if todo_uri or todo_px:
            try:
                await asyncio.wait_for(asyncio.gather(*(self._load_uri(x) for x in todo_uri),
                                                      *(self._price_for(x) for x in todo_px)), timeout=6)
            except asyncio.TimeoutError:
                pass
            page = [self._to_market(m.id, self._markets[m.id]) for m in page]
        return page

    async def _price_for(self, m: dict) -> None:
        """Last trade for one market from its YES then NO mint's own transaction history."""
        m["px_checked"] = time.time()
        for mint in (m["yes_mint"], m["no_mint"]):
            sigs = await self.rpc("getSignaturesForAddress", [mint, {"limit": 4}])
            for sg in sigs:
                if sg.get("err"):
                    continue
                t = await self._reduce_tx(sg["signature"])
                if t:
                    self._price_from([t])
                    self._priced.add(t["sig"])
                if m["yes_mint"] in self._last:
                    return

    async def search_markets(self, q: str, limit: int = 20) -> list[Market]:
        ql = q.lower()
        return [m for m in await self.list_markets("all", 1000) if ql in m.question.lower()][:limit]

    async def get_market(self, market_id: str) -> Market | None:
        await self.ensure_fresh()
        for a, m in self._markets.items():
            if market_id in (a, m["yes_mint"], m["no_mint"]):
                return self._to_market(a, m)
        return None


world_chain = WorldChainAdapter()
