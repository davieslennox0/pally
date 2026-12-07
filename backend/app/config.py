"""Runtime configuration. Every value comes from the environment (.env locally, project env on Vercel)."""
from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_DIR / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Pally"
    PUBLIC_BASE_URL: str = "http://localhost:5173"

    # --- Markets -------------------------------------------------------------
    ADAPTER: str = "world_chain"     # world_chain | dflow | world
    SOLANA_RPC_URL: str = "https://api.mainnet-beta.solana.com"

    # World (world.xyz) catalog/order proxies. Unofficial; currently 401, kept for completeness.
    WORLD_MARKETS_URL: str = "https://markets-api-proxy.world-xyz.workers.dev/api/v1/markets"
    WORLD_ORDER_URL: str = "https://aggregator-api-proxy.world-xyz.workers.dev/order"
    WORLD_ORIGIN: str = "https://world.xyz"
    WORLD_API_KEY: str = ""
    # How the key is sent: a header name ("x-api-key", "x-world-api-key", …) or "bearer" for Authorization: Bearer.
    WORLD_API_KEY_HEADER: str = "x-api-key"

    # DFlow (official). Prod hosts need DFLOW_API_KEY (x-api-key).
    DFLOW_METADATA_URL: str = "https://prediction-markets-api.dflow.net"
    DFLOW_TRADE_URL: str = "https://dev-quote-api.dflow.net"
    DFLOW_API_KEY: str = ""
    DFLOW_API_KEY_HEADER: str = "x-api-key"       # or "bearer"
    TRADING_ENABLED: bool = False    # stays off until a trading key is set
    # Which venue builds orders once trading is on: "dflow" (DFLOW_TRADE_URL) or "world" (WORLD_ORDER_URL).
    ORDER_VENUE: str = "dflow"
    PRICE_OVERLAY: bool = True
    # Where the indexer reads markets: "world_api" (official catalog: live bid/ask, games, price to beat) or
    # "world_chain" (on-chain reader). world_api falls back to world_chain on any failure.
    MARKET_SOURCE: str = "world_api"
    WORLD_LANDER_URL: str = "https://lander.world.xyz"   # World's transaction submission (adds its own signature)
    # Wallets allowed to trade before TRADING_ENABLED is on for everyone (comma list), for the first live tests.
    TRADING_WALLETS: str = ""       # indexer overlays live bid/ask from World's catalog when WORLD_API_KEY works

    THESPORTSDB_KEY: str = "123"     # TheSportsDB public test key; premium key drops in here

    # --- Naira ramp (Fonbnk) --------------------------------------------------
    RAMP_MODE: str = "mock"          # mock | sandbox | live
    RAMP_MOCK_RATE: float = 1550.0   # demo NGN per USDC (mock mode only)
    RAMP_MOCK_FEE_PCT: float = 3.5   # demo fee (mock mode only)
    FONBNK_CLIENT_ID: str = ""
    FONBNK_CLIENT_SECRET: str = ""   # base64, from the Fonbnk dashboard (Integration)
    FONBNK_SOURCE: str = ""          # widget source id
    FONBNK_URL_SECRET: str = ""      # widget URL signature secret (HS256)
    FONBNK_WEBHOOK_SECRET: str = ""

    # --- Email login (Privy) -------------------------------------------------
    PRIVY_APP_ID: str = ""           # public app id; empty = wallet connect only

    # --- Leverage (devnet escrow program) -------------------------------------
    LEV_CLUSTER: str = "devnet"
    LEV_RPC_URL: str = "https://api.devnet.solana.com"
    LEV_PROGRAM_ID: str = "3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV"
    LEV_MINT: str = ""                  # pUSDC (Pally USDC) test mint, 6 decimals
    LEV_TREASURY: str = ""              # treasury owner (receives rounding dust)
    LEV_KEEPER_KEY: str = ""            # path to the keeper keypair (VPS only)
    LEV_FAUCET_SECRET: str = ""         # pUSDC mint authority, JSON byte array (server only; devnet)
    LEV_PRICE_OVERRIDE: str = ""        # devnet test hook "contract:bps", ignored unless LEV_CLUSTER=devnet
    LEV_HOUSE: str = ""                 # "Pally House" market-maker wallet (public key, shown as a label)
    LEV_HOUSE_KEY: str = ""             # path to the house keypair (VPS only)

    # --- App -----------------------------------------------------------------
    DATABASE_URL: str = f"sqlite:///{BACKEND_DIR / 'data' / 'pally.db'}"
    # HMAC key for sign-in nonces and session tokens. Required in production.
    SESSION_SECRET: str = ""
    SESSION_DAYS: int = 30
    CORS_ORIGINS: str = ""           # comma list; empty = same-origin only
    LOG_LEVEL: str = "INFO"

    def trading_for(self, wallet: str | None) -> bool:
        """Trading for this wallet: on for everyone, or only for allowlisted test wallets."""
        if self.trading_live:
            return True
        key = self.WORLD_API_KEY if self.ORDER_VENUE == "world" else self.DFLOW_API_KEY
        allow = {w.strip() for w in self.TRADING_WALLETS.split(",") if w.strip()}
        return bool(key) and bool(wallet) and wallet in allow

    @property
    def trading_live(self) -> bool:
        key = self.WORLD_API_KEY if self.ORDER_VENUE == "world" else self.DFLOW_API_KEY
        return self.TRADING_ENABLED and bool(key)


settings = Settings()


def key_headers(key: str, how: str) -> dict[str, str]:
    """Auth header for a provider key: a header name, or "bearer" for Authorization: Bearer <key>."""
    if not key:
        return {}
    if how.strip().lower() == "bearer":
        return {"authorization": f"Bearer {key}"}
    return {how.strip() or "x-api-key": key}
