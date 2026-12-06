import hashlib
import threading
import time
from typing import Any, Optional
from urllib.parse import urlparse, urlunparse, parse_qsl, urlencode

from app.config import CACHE_TTL_SECONDS


class ValidationCache:
    """Thread-safe in-memory TTL cache to avoid redundant LLM/search calls."""

    def __init__(self, ttl_seconds: int = CACHE_TTL_SECONDS, max_entries: int = 500):
        self._ttl = ttl_seconds
        self._max_entries = max_entries
        self._lock = threading.Lock()
        self._store: dict[str, tuple[float, dict[str, Any]]] = {}
        self._reports: dict[str, dict[str, Any]] = {}

    @staticmethod
    def normalize_url(url: str) -> str:
        parsed = urlparse(url.strip())
        query = urlencode(sorted(parse_qsl(parsed.query, keep_blank_values=True)))
        path = parsed.path.rstrip("/") or "/"
        return urlunparse((
            parsed.scheme.lower(),
            parsed.netloc.lower(),
            path,
            "",
            query,
            "",
        ))

    @classmethod
    def make_key(cls, kind: str, value: str) -> str:
        normalized = cls.normalize_url(value) if kind == "url" else " ".join(value.split())
        digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
        return f"{kind}:{digest}"

    def get(self, key: str) -> Optional[dict[str, Any]]:
        now = time.time()
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            expires_at, payload = entry
            if now > expires_at:
                self._store.pop(key, None)
                return None
            return payload

    def set(self, key: str, payload: dict[str, Any]) -> None:
        now = time.time()
        with self._lock:
            if len(self._store) >= self._max_entries:
                # Evict expired first, otherwise oldest entry
                expired = [k for k, (exp, _) in self._store.items() if now > exp]
                for k in expired:
                    self._store.pop(k, None)
                if len(self._store) >= self._max_entries:
                    oldest_key = min(self._store.items(), key=lambda item: item[1][0])[0]
                    self._store.pop(oldest_key, None)
            self._store[key] = (now + self._ttl, payload)
            report_id = (payload.get("details") or {}).get("report_id")
            if report_id:
                self._reports[str(report_id)] = payload

    def get_report(self, report_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            return self._reports.get(report_id)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self._reports.clear()


validation_cache = ValidationCache()
