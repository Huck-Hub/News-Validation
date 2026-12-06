from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from pymongo import MongoClient, DESCENDING
from pymongo.collection import Collection

from app.config import MONGODB_DB_NAME, MONGODB_URI


class MongoStore:
    """
    Optional MongoDB Atlas persistence layer for:
    - Shared validation cache that survives Render free-tier spin-downs
    - Shareable validation report lookup by report_id
    - Future user accounts, usage quotas, and subscription tiers

    Degrades gracefully to a no-op if MONGODB_URI is not configured or unreachable.
    """

    def __init__(self) -> None:
        self._client: Optional[MongoClient] = None
        self._collection: Optional[Collection] = None
        self._connected: bool = False
        self._last_error: Optional[str] = None
        self._connect()

    def _connect(self) -> None:
        if not MONGODB_URI:
            return
        try:
            client = MongoClient(
                MONGODB_URI,
                serverSelectionTimeoutMS=5000,
                connectTimeoutMS=5000,
                socketTimeoutMS=8000,
            )
            client.admin.command("ping")
            db = client[MONGODB_DB_NAME]
            col = db["validations"]
            col.create_index("report_id", unique=True, sparse=True)
            col.create_index([("cache_key", 1), ("created_at", DESCENDING)])
            self._client = client
            self._collection = col
            self._connected = True
            self._last_error = None
        except Exception as exc:
            self._connected = False
            self._last_error = str(exc)

    @property
    def connected(self) -> bool:
        return self._connected and self._collection is not None

    @property
    def last_error(self) -> Optional[str]:
        return self._last_error

    def get_cached(self, cache_key: str) -> Optional[dict[str, Any]]:
        if not self.connected or self._collection is None:
            return None
        try:
            now = datetime.now(timezone.utc)
            doc = self._collection.find_one(
                {"cache_key": cache_key, "expires_at": {"$gt": now}},
                sort=[("created_at", DESCENDING)],
            )
            if doc and isinstance(doc.get("payload"), dict):
                return doc["payload"]
        except Exception:
            return None
        return None

    def save_validation(
        self,
        cache_key: str,
        report_id: str,
        payload: dict[str, Any],
        ttl_seconds: int,
    ) -> bool:
        if not self.connected or self._collection is None:
            return False
        try:
            now = datetime.now(timezone.utc)
            self._collection.insert_one(
                {
                    "report_id": report_id,
                    "cache_key": cache_key,
                    "url": payload.get("url", ""),
                    "score": payload.get("score"),
                    "verdict": payload.get("verdict"),
                    "created_at": now,
                    "expires_at": now + timedelta(seconds=ttl_seconds),
                    "payload": payload,
                }
            )
            return True
        except Exception:
            return False

    def get_report(self, report_id: str) -> Optional[dict[str, Any]]:
        if not self.connected or self._collection is None:
            return None
        try:
            doc = self._collection.find_one({"report_id": report_id})
            if doc and isinstance(doc.get("payload"), dict):
                return doc["payload"]
        except Exception:
            return None
        return None


mongo_store = MongoStore()
