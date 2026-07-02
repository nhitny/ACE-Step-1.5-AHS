"""Unit tests for the API root redirect route."""

from __future__ import annotations

import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from acestep.api.http.root_route import register_root_route


class RootRouteTests(unittest.TestCase):
    """Behavior tests for the browser-friendly API root redirect."""

    def test_root_redirects_to_redoc(self) -> None:
        """GET / should redirect to the ReDoc endpoint."""

        app = FastAPI()
        register_root_route(app)

        client = TestClient(app)
        response = client.get("/", follow_redirects=False)

        self.assertEqual(307, response.status_code)
        self.assertEqual("/redoc", response.headers["location"])


if __name__ == "__main__":
    unittest.main()
