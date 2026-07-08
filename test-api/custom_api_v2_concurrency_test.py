"""Concurrent smoke test for custom_api_v2 endpoints.

Usage:
    uv run python test-api/custom_api_v2_concurrency_test.py
    uv run python test-api/custom_api_v2_concurrency_test.py 100
    uv run python test-api/custom_api_v2_concurrency_test.py 100 https://api.siu.edu.vn/ai-agent-generate-music/health

Default behavior sends concurrent GET requests to ``/health`` and reports:
- success/failure counts
- HTTP status distribution
- latency summary (avg/min/max/p50/p95/p99)

This is intended as a lightweight concurrency smoke test for a running server.
"""

import asyncio
import json
import sys
import time
from collections import Counter
from typing import Any

import aiohttp

DEFAULT_REQUESTS = 100
DEFAULT_URL = "https://api.siu.edu.vn/ai-agent-generate-music/"
DEFAULT_TIMEOUT_SECONDS = 15


async def _send_health_request(
    session: aiohttp.ClientSession,
    url: str,
    index: int,
    timeout_seconds: int,
) -> dict[str, Any]:
    """Send one GET request and capture status, body preview, and latency."""
    started_at = time.monotonic()
    try:
        async with session.get(
            url,
            timeout=aiohttp.ClientTimeout(total=timeout_seconds),
        ) as response:
            body_text = await response.text()
            elapsed_ms = round((time.monotonic() - started_at) * 1000, 2)
            parsed_body: Any
            try:
                parsed_body = json.loads(body_text)
            except json.JSONDecodeError:
                parsed_body = body_text[:200]
            return {
                "index": index,
                "ok": 200 <= response.status < 300,
                "status_code": response.status,
                "elapsed_ms": elapsed_ms,
                "body": parsed_body,
            }
    except Exception as exc:
        elapsed_ms = round((time.monotonic() - started_at) * 1000, 2)
        return {
            "index": index,
            "ok": False,
            "status_code": "error",
            "elapsed_ms": elapsed_ms,
            "error": str(exc),
        }


def _percentile(values: list[float], fraction: float) -> float:
    """Return a simple nearest-rank percentile for non-empty lists."""
    if not values:
        return 0.0
    sorted_values = sorted(values)
    position = min(len(sorted_values) - 1, int(len(sorted_values) * fraction))
    return sorted_values[position]


async def run_test(
    request_count: int,
    url: str,
    timeout_seconds: int,
) -> int:
    """Run the concurrent test and print a concise summary."""
    connector = aiohttp.TCPConnector(limit=0, ssl=False)
    async with aiohttp.ClientSession(connector=connector) as session:
        tasks = [
            asyncio.create_task(
                _send_health_request(session, url, index + 1, timeout_seconds)
            )
            for index in range(request_count)
        ]

        started_at = time.monotonic()
        results = await asyncio.gather(*tasks)
        total_seconds = time.monotonic() - started_at

    successes = [item for item in results if item["ok"]]
    failures = [item for item in results if not item["ok"]]
    latencies = [item["elapsed_ms"] for item in results]
    status_counts = Counter(str(item["status_code"]) for item in results)

    print("=" * 60)
    print("CUSTOM API V2 CONCURRENCY TEST")
    print("=" * 60)
    print(f"URL:           {url}")
    print(f"Requests:      {request_count}")
    print(f"Success:       {len(successes)}")
    print(f"Failed:        {len(failures)}")
    print(f"Wall time:     {total_seconds:.2f}s")
    print(f"Throughput:    {request_count / total_seconds:.2f} req/s")
    print(f"Avg latency:   {sum(latencies) / len(latencies):.2f} ms")
    print(f"Min latency:   {min(latencies):.2f} ms")
    print(f"Max latency:   {max(latencies):.2f} ms")
    print(f"P50 latency:   {_percentile(latencies, 0.50):.2f} ms")
    print(f"P95 latency:   {_percentile(latencies, 0.95):.2f} ms")
    print(f"P99 latency:   {_percentile(latencies, 0.99):.2f} ms")
    print(f"Status counts: {dict(sorted(status_counts.items()))}")

    if failures:
        print()
        print("Sample failures:")
        for item in failures[:5]:
            print(
                f"  #{item['index']} status={item['status_code']} "
                f"latency={item['elapsed_ms']:.2f}ms "
                f"error={item.get('error', item.get('body'))}"
            )

    health_states = Counter()
    for item in successes:
        body = item.get("body")
        if isinstance(body, dict) and "status" in body:
            health_states[str(body["status"])] += 1
    if health_states:
        print(f"Health states: {dict(sorted(health_states.items()))}")

    print("=" * 60)
    return 0 if not failures else 1


def main() -> int:
    """Parse CLI args and execute the concurrent health test."""
    request_count = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_REQUESTS
    url = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_URL
    timeout_seconds = int(sys.argv[3]) if len(sys.argv) > 3 else DEFAULT_TIMEOUT_SECONDS
    return asyncio.run(run_test(request_count, url, timeout_seconds))


if __name__ == "__main__":
    raise SystemExit(main())
