"""Helpers for optional MinIO / S3 object storage."""

from __future__ import annotations

import urllib.error
import urllib.request


def is_minio_reachable(endpoint_url: str | None, timeout_seconds: float = 2.5) -> bool:
    if not endpoint_url:
        return False
    base = endpoint_url.rstrip("/")
    health = f"{base}/minio/health/live"
    try:
        with urllib.request.urlopen(health, timeout=timeout_seconds) as resp:
            return resp.status == 200
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return False