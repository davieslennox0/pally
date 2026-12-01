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

    # DFlow (official). Prod hosts need DFLOW_API_KEY (x-api-key).
    DFLOW_METADATA_URL: str = "https://prediction-markets-api.dflow.net"
    DFLOW_TRADE_URL: str = "https://dev-quote-api.dflow.net"
    DFLOW_API_KEY: str = ""
    TRADING_ENABLED: bool = False    # stays off until DFLOW_API_KEY is set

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

    # --- App -----------------------------------------------------------------
    DATABASE_URL: str = f"sqlite:///{BACKEND_DIR / 'data' / 'pally.db'}"
    # HMAC key for sign-in nonces and session tokens. Required in production.
    SESSION_SECRET: str = ""
    SESSION_DAYS: int = 30
    CORS_ORIGINS: str = ""           # comma list; empty = same-origin only
    LOG_LEVEL: str = "INFO"

    @property
    def trading_live(self) -> bool:
        return self.TRADING_ENABLED and bool(self.DFLOW_API_KEY)


settings = Settings()
