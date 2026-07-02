"""Custom docs routes that work both at root and behind a URL prefix."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.openapi.docs import get_redoc_html, get_swagger_ui_html
from fastapi.responses import HTMLResponse


def register_docs_routes(app: FastAPI) -> None:
    """Register docs routes that reference OpenAPI with a relative path."""

    @app.get("/docs", include_in_schema=False)
    async def swagger_ui_html() -> HTMLResponse:
        """Serve Swagger UI with a relative OpenAPI URL for prefix-safe deployments."""

        return get_swagger_ui_html(openapi_url="openapi.json", title=f"{app.title} - Swagger UI")

    @app.get("/redoc", include_in_schema=False)
    async def redoc_html() -> HTMLResponse:
        """Serve ReDoc with a relative OpenAPI URL for prefix-safe deployments."""

        return get_redoc_html(openapi_url="openapi.json", title=f"{app.title} - ReDoc")
