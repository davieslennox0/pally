"""Vercel Python entrypoint: the FastAPI app in backend/app, served under /api/*."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.db import init_db  # noqa: E402
from app.main import app  # noqa: E402,F401

init_db()   # idempotent; lifespan events aren't guaranteed on serverless
