"""Test: 100 students x 1 request = 100 one-shot 90s audio, verify dashboard logs.

Usage:
    uv run python test-api/dashboard_log_test.py

Flow:
    1. Queue 100 x POST /one-shot (duration=90, returns task_id immediately)
    2. Poll /task/{task_id} until all complete
    3. Check admin-manager dashboard for logged entries

Requires:
    - API server running (custom_api_v2.py)
    - Admin-manager backend running on localhost:4000
"""

import asyncio
import json
import random
import sys
import time
from collections import Counter
from typing import Any

import aiohttp

API_BASE = "https://api.siu.edu.vn/ai-agent-generate-music"
ADMIN_BASE = "http://localhost:9012"
ADMIN_USER = "admin"
ADMIN_PASS = "admin123"

STUDENTS = [
    485, 598, 521, 536, 465, 627, 497, 469, 689, 489,
    578, 423, 503, 476, 603, 654, 364, 475, 559, 455,
    349, 4, 480, 440, 631, 545, 430, 563, 643, 448,
    586, 362, 444, 454, 357, 612, 673, 371, 386, 648,
    530, 630, 488, 623, 553, 356, 542, 582, 540, 407,
    351, 614, 662, 619, 608, 450, 589, 354, 375, 636,
    595, 509, 379, 543, 368, 511, 686, 390, 668, 353,
    653, 649, 529, 383, 443, 399, 484, 671, 607, 393,
    478, 472, 433, 487, 382, 449, 459, 429, 684, 594,
    590, 2, 397, 414, 505, 404, 597, 622, 467, 534,
]

PROMPTS = [
    "Create an epic orchestral piece with powerful brass and string sections, grand crescendos and a triumphant finale",
    "Compose a melancholic piano ballad with gentle strings, soft vocal melodies and a nostalgic atmosphere",
    "Produce an upbeat electronic dance track with heavy bass drops, syncopated synths and driving rhythm",
    "Generate a serene ambient soundscape with nature sounds, soft pads and evolving ethereal textures",
    "Write an energetic rock anthem with distorted guitars, powerful drum fills and an uplifting chorus",
    "Create a smooth jazz piece with saxophone lead, walking bass, brushed drums and rich harmonies",
    "Compose a cinematic sci-fi soundtrack with pulsing synths, cosmic pads and a sense of wonder",
    "Produce a traditional Vietnamese folk-inspired piece with dan bau, bamboo flute and gentle percussion",
    "Create a soulful R&B track with smooth harmonies, warm analog synths, groovy bass and laid-back drums",
    "Generate a dramatic film score with tense strings, deep brass stabs and epic heroic themes",
]

REQUESTS_PER_STUDENT = 1
TOTAL_REQUESTS = len(STUDENTS) * REQUESTS_PER_STUDENT
QUEUE_TIMEOUT = 10
POLL_TIMEOUT = 600
POLL_INTERVAL = 5


async def _admin_login() -> str:
    async with aiohttp.ClientSession() as s:
        async with s.post(
            f"{ADMIN_BASE}/api/login",
            json={"username": ADMIN_USER, "password": ADMIN_PASS},
        ) as r:
            return (await r.json())["token"]


async def _get_dashboard_logs(token: str) -> list[dict]:
    async with aiohttp.ClientSession() as s:
        async with s.get(
            f"{ADMIN_BASE}/api/dashboard/logs?limit=200",
            headers={"Authorization": f"Bearer {token}"},
        ) as r:
            return (await r.json()).get("data", [])


async def _queue_one_shot(
    session: aiohttp.ClientSession,
    student_id: int,
    index: int,
) -> dict[str, Any]:
    """POST /one-shot, return immediately with task_id."""
    prompt = random.choice(PROMPTS)
    t0 = time.monotonic()
    try:
        async with session.post(
            f"{API_BASE}/one-shot",
            json={
                "query": prompt,
                "user_id": str(student_id),
                "duration": 90,
                "batch_size": 1,
                "audio_format": "mp3",
            },
            timeout=aiohttp.ClientTimeout(total=QUEUE_TIMEOUT),
        ) as resp:
            elapsed = round((time.monotonic() - t0) * 1000, 2)
            data = await resp.json()
            return {
                "index": index,
                "student_id": student_id,
                "task_id": data.get("task_id"),
                "status": data.get("status", "error"),
                "queue_ms": elapsed,
                "ok": resp.status < 500 and data.get("task_id") is not None,
            }
    except Exception as e:
        elapsed = round((time.monotonic() - t0) * 1000, 2)
        return {
            "index": index, "student_id": student_id,
            "task_id": None, "status": "error",
            "queue_ms": elapsed, "ok": False, "error": str(e),
        }


async def _poll_task(
    session: aiohttp.ClientSession,
    task_id: str,
    index: int,
    student_id: int,
) -> dict[str, Any]:
    """Poll /task/{task_id} until done/failed, return final result."""
    deadline = time.monotonic() + POLL_TIMEOUT
    poll_count = 0
    while time.monotonic() < deadline:
        poll_count += 1
        try:
            async with session.get(
                f"{API_BASE}/task/{task_id}",
                timeout=aiohttp.ClientTimeout(total=10),
            ) as resp:
                data = await resp.json()
                status = data.get("status")
                if status == "done":
                    return {
                        "index": index, "student_id": student_id,
                        "task_id": task_id, "status": "done",
                        "polls": poll_count, "ok": True,
                    }
                if status == "failed":
                    err = data.get("result", {}).get("error", "unknown")
                    return {
                        "index": index, "student_id": student_id,
                        "task_id": task_id, "status": "failed",
                        "polls": poll_count, "ok": False,
                        "error": err,
                    }
        except Exception:
            pass
        await asyncio.sleep(POLL_INTERVAL)
    return {
        "index": index, "student_id": student_id,
        "task_id": task_id, "status": "timeout",
        "polls": poll_count, "ok": False, "error": "poll timeout",
    }


def _percentile(values: list[float], fraction: float) -> float:
    if not values:
        return 0.0
    sv = sorted(values)
    return sv[min(len(sv) - 1, int(len(sv) * fraction))]


async def run_test() -> int:
    print("=" * 65)
    print("DASHBOARD LOG TEST — 100 students x 1 one-shot (90s)")
    print("=" * 65)
    for s in STUDENTS:
        print(f"  ID {s}")
    print(f"  Total: {TOTAL_REQUESTS} requests, duration=90s each")
    print()

    # 1. Login
    print("[1] Logging into admin-manager...")
    token = await _admin_login()
    print(f"    Token: {token[:20]}...")

    # 2. Snapshot before
    print("[2] Snapshotting current dashboard logs...")
    before = await _get_dashboard_logs(token)
    print(f"    Existing logs: {len(before)}")

    # 3a. Queue all 100 one-shot requests
    print(f"\n[3a] Queuing {TOTAL_REQUESTS} one-shot requests...")
    connector = aiohttp.TCPConnector(limit=50, ssl=False)
    async with aiohttp.ClientSession(connector=connector) as session:
        queue_tasks = []
        seq = 0
        for _ in range(REQUESTS_PER_STUDENT):
            for student_id in STUDENTS:
                seq += 1
                queue_tasks.append(_queue_one_shot(session, student_id, seq))

        t0 = time.monotonic()
        queue_results = await asyncio.gather(*queue_tasks)
        queue_time = time.monotonic() - t0

    queued_ok = [r for r in queue_results if r.get("ok")]
    queued_fail = [r for r in queue_results if not r.get("ok")]
    print(f"    Queued: {len(queued_ok)}/{TOTAL_REQUESTS} in {queue_time:.2f}s")
    if queued_fail:
        for f in queued_fail[:3]:
            print(f"    FAIL queue #{f['index']} student={f['student_id']} {f.get('error')}")

    if not queued_ok:
        print("    ✗ No tasks queued. Aborting.")
        return 1

    # 3b. Poll all task_ids until done
    print(f"\n[3b] Polling {len(queued_ok)} tasks until complete...")
    async with aiohttp.ClientSession(connector=connector) as session:
        poll_tasks = [
            _poll_task(session, r["task_id"], r["index"], r["student_id"])
            for r in queued_ok
        ]
        t0 = time.monotonic()
        poll_results = await asyncio.gather(*poll_tasks)
        poll_time = time.monotonic() - t0

    done = [r for r in poll_results if r.get("status") == "done"]
    failed = [r for r in poll_results if r.get("status") == "failed"]
    timeout = [r for r in poll_results if r.get("status") == "timeout"]
    total_polls = sum(r.get("polls", 0) for r in poll_results)

    print(f"    Completed in {poll_time:.1f}s  ({total_polls} total polls)")
    print(f"    Done:   {len(done)}")
    print(f"    Failed: {len(failed)}")
    print(f"    Timeout: {len(timeout)}")

    if failed:
        print("    Sample failures:")
        for f in failed[:3]:
            print(f"      #{f['index']} student={f['student_id']} {f.get('error')}")

    # 4. Check dashboard logs
    print(f"\n[4] Checking dashboard logs after test...")
    await asyncio.sleep(3)
    after = await _get_dashboard_logs(token)
    new_count = len(after) - len(before)
    print(f"    Before: {len(before)} logs")
    print(f"    After:  {len(after)} logs")
    print(f"    New:    {new_count} logs")

    user_counts = Counter(log.get("user_id") for log in after)
    matched = 0
    print("\n    Logs per student:")
    for s in STUDENTS:
        sid = str(s)
        c = user_counts.get(sid, 0)
        mark = "✓" if c > 0 else "✗"
        if c > 0:
            matched += 1
        print(f"      ID {sid:>3s}  {c:3d} logs  {mark}")

    print(f"\n    Students with logs: {matched}/{len(STUDENTS)}")
    if new_count > 0:
        print("    ✓ Logs are being recorded on the dashboard!")
    else:
        print("    ✗ No new logs. Check API <> admin-manager connection.")

    print("=" * 65)
    return 0 if new_count > 0 else 1


def main() -> int:
    return asyncio.run(run_test())


if __name__ == "__main__":
    raise SystemExit(main())
