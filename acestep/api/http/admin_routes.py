"""Admin HTTP routes for viewing request logs and usage statistics."""

from __future__ import annotations

from typing import Any, Callable, Optional

from fastapi import FastAPI, Header, Query, Request


def register_admin_routes(
    app: FastAPI,
    *,
    verify_api_key: Callable[..., Any],
    log_store: Any,
) -> None:
    """Register admin-only endpoints for log inspection and statistics.

    Args:
        app: FastAPI application instance.
        verify_api_key: Dependency for API key authentication.
        log_store: ``RequestLogStore`` instance.
    """

    @app.get("/api/admin/logs")
    async def get_admin_logs(
        request: Request,
        authorization: Optional[str] = Header(None),
        user_id: Optional[str] = Query(None, description="Filter by user_id"),
        endpoint: Optional[str] = Query(None, description="Filter by endpoint (substring)"),
        date_from: Optional[str] = Query(None, description="ISO date (>=)"),
        date_to: Optional[str] = Query(None, description="ISO date (<=)"),
        page: int = Query(1, ge=1, description="Page number"),
        limit: int = Query(50, ge=1, le=200, description="Items per page"),
        sort: str = Query("desc", pattern="^(asc|desc)$"),
    ):
        """Return paginated request logs with optional filters."""
        verify_api_key(authorization)
        offset = (page - 1) * limit
        entries, total = log_store.query(
            user_id=user_id,
            endpoint=endpoint,
            date_from=date_from,
            date_to=date_to,
            limit=limit,
            offset=offset,
            sort=sort,
        )
        return {
            "data": entries,
            "total": total,
            "page": page,
            "limit": limit,
        }

    @app.get("/api/admin/stats")
    async def get_admin_stats(
        request: Request,
        authorization: Optional[str] = Header(None),
    ):
        """Return aggregated usage statistics."""
        verify_api_key(authorization)
        return log_store.stats()

    @app.post("/api/admin/logs")
    async def create_admin_log(
        request: Request,
        authorization: Optional[str] = Header(None),
    ):
        """Manually push a log entry (for external systems)."""
        verify_api_key(authorization)
        body = await request.json()
        log_id = await log_store.add(body)
        return {"id": log_id}
