"""Unit tests for prefix-safe API docs routes."""

from __future__ import annotations

import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from acestep.api.http.docs_routes import register_docs_routes


class DocsRoutesTests(unittest.TestCase):
    """Behavior tests for custom docs pages behind a deployment prefix."""

    def test_redoc_uses_relative_openapi_url(self) -> None:
        """GET /redoc should reference a relative OpenAPI document path."""

        app = FastAPI(docs_url=None, redoc_url=None)
        register_docs_routes(app)

        client = TestClient(app)
        response = client.get("/redoc")

        self.assertEqual(200, response.status_code)
        self.assertIn('spec-url="openapi.json"', response.text)
        self.assertNotIn('spec-url="/openapi.json"', response.text)


if __name__ == "__main__":
    unittest.main()
