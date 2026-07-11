"""Serve the exported admin-manager frontend with simple route rewrites."""

from __future__ import annotations

import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

BASE_PATH = "/summer/ai-agent-roleplay/admin"


class ExportHandler(SimpleHTTPRequestHandler):
    """Map clean routes to exported HTML files and serve static assets."""

    def __init__(self, *args, directory: str | None = None, **kwargs):
        super().__init__(*args, directory=directory, **kwargs)

    def translate_path(self, path: str) -> str:
        parsed = urlparse(path)
        request_path = unquote(parsed.path)
        root = Path(self.directory or ".").resolve()

        if request_path.startswith(BASE_PATH):
            request_path = request_path[len(BASE_PATH):] or "/"

        if request_path in {"", "/"}:
            return str(root / "index.html")
        if request_path == "/dashboard":
            return str(root / "dashboard.html")
        if request_path == "/jobs":
            return str(root / "jobs.html")
        if request_path.startswith("/job/") and request_path.count("/") == 2:
            return str(root / "job" / "[id].html")

        candidate = (root / request_path.lstrip("/")).resolve()
        try:
            candidate.relative_to(root)
        except ValueError:
            return str(root / "404.html")

        if candidate.is_dir():
            index_file = candidate / "index.html"
            if index_file.exists():
                return str(index_file)
        if candidate.exists():
            return str(candidate)
        if not candidate.suffix:
            html_candidate = candidate.with_suffix(".html")
            if html_candidate.exists():
                return str(html_candidate)
        return str(root / "404.html")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=9090)
    parser.add_argument("--dir", default="out")
    args = parser.parse_args()

    directory = str(Path(args.dir).resolve())
    handler = lambda *h_args, **h_kwargs: ExportHandler(*h_args, directory=directory, **h_kwargs)
    server = ThreadingHTTPServer((args.host, args.port), handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
