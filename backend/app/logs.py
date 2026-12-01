"""Structured JSON logs to stdout (pm2 captures them)."""
from __future__ import annotations

import json
import logging
import sys
import time

_SECRET_KEYS = {"authorization", "session", "token",
                "secret", "passphrase", "signature", "apikey", "api_key", "x-api-key"}


def redact(obj):  # noqa: ANN001, ANN201
    """Recursively redact secret-looking keys before anything is logged or stored."""
    if isinstance(obj, dict):
        return {k: ("[redacted]" if k.lower() in _SECRET_KEYS else redact(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [redact(v) for v in obj]
    return obj


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out = {
            "ts": round(time.time(), 3),
            "level": record.levelname.lower(),
            "logger": record.name,
            "msg": record.getMessage(),
        }
        fields = getattr(record, "fields", None)
        if fields:
            out.update(redact(fields))
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str)


def setup_logging(level: str = "INFO") -> None:
    h = logging.StreamHandler(sys.stdout)
    h.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [h]
    root.setLevel(level)
    logging.getLogger("uvicorn.access").setLevel("WARNING")
    logging.getLogger("httpx").setLevel("WARNING")


def log_event(logger: logging.Logger, msg: str, level: int = logging.INFO, **fields) -> None:  # noqa: ANN003
    logger.log(level, msg, extra={"fields": fields})
