"""In-memory request log store for tracking API usage by user_id."""

from __future__ import annotations

import asyncio
import time
from typing import Any


class RequestLogStore:
    """Thread-safe in-memory store for API request logs.

    Logs are stored with auto-incrementing IDs and a fixed maximum
    capacity (oldest entries are evicted).
    """

    def __init__(self, max_size: int = 10000) -> None:
        self._logs: list[dict[str, Any]] = []
        self._max_size = max_size
        self._seq = 0
        self._lock = asyncio.Lock()

    async def add(self, entry: dict[str, Any]) -> int:
        """Append a log entry and return its assigned ID.

        Args:
            entry: Log entry dict. Must include at least ``user_id``.

        Returns:
            The auto-assigned numeric ID of the new entry.
        """
        async with self._lock:
            self._seq += 1
            entry["id"] = self._seq
            entry["created_at"] = entry.get("created_at", time.strftime(
                "%Y-%m-%dT%H:%M:%S", time.localtime()
            ))
            self._logs.append(dict(entry))
            while len(self._logs) > self._max_size:
                self._logs.pop(0)
            return self._seq

    def query(
        self,
        *,
        user_id: str | None = None,
        endpoint: str | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        limit: int = 50,
        offset: int = 0,
        sort: str = "desc",
    ) -> tuple[list[dict[str, Any]], int]:
        """Query log entries with filtering, sorting, and pagination.

        Args:
            user_id: Filter by exact user_id match.
            endpoint: Filter by endpoint path (substring match).
            date_from: ISO date string; include entries on or after this date.
            date_to: ISO date string; include entries on or before this date.
            limit: Maximum entries per page.
            offset: Number of entries to skip.
            sort: ``"asc"`` or ``"desc"`` by creation time.

        Returns:
            Tuple of ``(entries, total_count)``.
        """
        filtered = list(self._logs)

        if user_id:
            filtered = [e for e in filtered if e.get("user_id") == user_id]
        if endpoint:
            filtered = [e for e in filtered if endpoint in (e.get("endpoint") or "")]
        if date_from:
            filtered = [e for e in filtered if (e.get("created_at") or "") >= date_from]
        if date_to:
            filtered = [e for e in filtered if (e.get("created_at") or "") <= date_to + "T23:59:59"]

        reverse = sort != "asc"
        filtered.sort(key=lambda e: e.get("id", 0), reverse=reverse)

        total = len(filtered)
        page = filtered[offset:offset + limit]
        return page, total

    def stats(self) -> dict[str, Any]:
        """Return aggregated usage statistics.

        Returns:
            Dict with total count and per-user breakdown.
        """
        total = len(self._logs)
        user_counts: dict[str, int] = {}
        endpoint_counts: dict[str, int] = {}
        for entry in self._logs:
            uid = entry.get("user_id") or "unknown"
            user_counts[uid] = user_counts.get(uid, 0) + 1
            ep = entry.get("endpoint") or "unknown"
            endpoint_counts[ep] = endpoint_counts.get(ep, 0) + 1

        by_user = [
            {"user_id": uid, "count": cnt}
            for uid, cnt in sorted(user_counts.items(), key=lambda x: -x[1])
        ][:20]

        by_endpoint = [
            {"endpoint": ep, "count": cnt}
            for ep, cnt in sorted(endpoint_counts.items(), key=lambda x: -x[1])
        ]

        return {
            "total": total,
            "by_user": by_user,
            "by_endpoint": by_endpoint,
        }
