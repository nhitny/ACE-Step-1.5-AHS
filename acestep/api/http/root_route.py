"""HTTP route for the API server root path."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.responses import RedirectResponse


def register_root_route(app: FastAPI) -> None:
    """Register a browser-friendly root route that redirects to API docs."""

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        """Redirect the API root path to the ReDoc documentation page."""

        return RedirectResponse(url="/redoc")
