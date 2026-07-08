"""Load test: concurrent requests to production /one-shot (non-blocking + poll).

Usage:
    uv run python test-api/real_load_test.py [num_requests]

Flow:
    POST /one-shot (returns immediately with task_id)
    Then poll /task/{task_id} until all tasks complete.
"""

import asyncio
import json
import os
import random
import sys
import time
from datetime import datetime, timezone

import aiohttp

CUSTOM_API = "https://api.siu.edu.vn/ai-agent-generate-music"
STUDENT_IDS = [1, 2, 3, 4, 5]
PROMPTS = [
    "Create an epic orchestral piece with powerful brass and string sections, building from a soft intro to a grand climax, 90 seconds",
    "Compose a melancholic piano ballad with gentle strings accompaniment, evoking feelings of nostalgia and rainy days, 90 seconds",
    "Produce an upbeat electronic dance track with heavy bass drops, syncopated synthesizer melodies, and driving four-on-the-floor rhythm, 90 seconds",
    "Generate a serene ambient soundscape with nature sounds, soft pads, evolving textures, and a sense of peaceful meditation, 90 seconds",
    "Write an energetic rock anthem with distorted electric guitars, powerful drum fills, and an uplifting sing-along chorus melody, 90 seconds",
    "Create a smooth jazz piece with saxophone lead, walking bass line, brushed drums, and sophisticated harmonic progressions, 90 seconds",
    "Compose a cinematic sci-fi soundtrack with theremin-like synth leads, pulsing arpeggios, and a sense of cosmic wonder and exploration, 90 seconds",
    "Produce a traditional Vietnamese folk-inspired piece featuring dan bau melodies, bamboo flute, and gentle percussion with modern production, 90 seconds",
    "Create a soulful R&B track with smooth vocal harmonies, warm analog synths, groovy bassline, and laid-back hip-hop influenced drums, 90 seconds",
    "Generate a dramatic film score with tense strings, deep brass stabs, building percussion, and an epic heroic theme melody, 90 seconds",
    "Compose a laid-back reggae track with off-beat guitar skanks, deep bass riddim, organ accents, and a chill tropical vibes atmosphere, 90 seconds",
    "Write a haunting dark ambient piece with eerie drones, processed field recordings, subtle glitch textures, and a unsettling atmospheric tension, 90 seconds",
    "Produce an uplifting gospel choir piece with powerful organ accompaniment, clapping percussion, call-and-response vocals, and spiritual energy, 90 seconds",
    "Create a funky disco track with wah-wah guitar, slap bass, horn section stabs, four-on-the-floor beat, and a groovy Saturday night feel, 90 seconds",
    "Compose a minimalist classical piece inspired by Philip Glass, with repeating piano arpeggios, gradual harmonic shifts, and meditative rhythmic patterns, 90 seconds",
    "Generate an atmospheric post-rock piece with ethereal guitar swells, crescendo dynamics, subtle glockenspiel melodies, and emotional depth, 90 seconds",
    "Produce a tropical house track with steel drum melodies, deep house bassline, shuffling percussion, ocean sound effects, and summer vibes, 90 seconds",
    "Create a mysterious world music fusion piece combining Middle Eastern oud, Indian tabla, Western strings, and exotic vocalizations, 90 seconds",
    "Write a high-energy drum and bass track with breakbeat percussion, deep sub-bass, atmospheric pads, and rapid-fire amen breaks, 90 seconds",
    "Compose a tender love theme for violin and piano with sweeping romantic melodies, rich harmonic progressions, and emotional crescendos, 90 seconds",
]


async def queue_one_shot(session, user_id, idx):
    """POST /one-shot, return immediately with task_id."""
    prompt = random.choice(PROMPTS)
    t0 = time.monotonic()
    try:
        async with session.post(
            f"{CUSTOM_API}/one-shot",
            json={
                "query": prompt,
                "user_id": str(user_id),
                "duration": 90,
                "batch_size": 1,
                "audio_format": "mp3",
            },
            timeout=aiohttp.ClientTimeout(total=30),
        ) as resp:
            elapsed = time.monotonic() - t0
            data = await resp.json()
            return {
                "idx": idx,
                "user_id": user_id,
                "task_id": data.get("task_id"),
                "status": data.get("status", "error"),
                "queue_seconds": round(elapsed, 3),
            }
    except Exception as e:
        elapsed = time.monotonic() - t0
        return {
            "idx": idx,
            "user_id": user_id,
            "task_id": None,
            "status": "error",
            "queue_seconds": round(elapsed, 3),
            "error": str(e),
        }


async def poll_task(session, task_id, idx, timeout=36000):
    """Poll /task/{task_id} until done/failed."""
    t0 = time.monotonic()
    deadline = t0 + timeout
    while time.monotonic() < deadline:
        try:
            async with session.get(
                f"{CUSTOM_API}/task/{task_id}",
                timeout=aiohttp.ClientTimeout(total=10),
            ) as resp:
                data = await resp.json()
                status = data.get("status")
                if status == "done":
                    result = data.get("result", {})
                    elapsed = time.monotonic() - t0
                    return {
                        "idx": idx,
                        "task_id": task_id,
                        "success": result.get("success", False),
                        "seconds": round(elapsed, 2),
                        "audios": len(result.get("audios", [])),
                        "error": result.get("error"),
                    }
                if status == "failed":
                    result = data.get("result", {})
                    elapsed = time.monotonic() - t0
                    return {
                        "idx": idx,
                        "task_id": task_id,
                        "success": False,
                        "seconds": round(elapsed, 2),
                        "audios": 0,
                        "error": result.get("error", "Processing failed"),
                    }
        except Exception:
            pass
        await asyncio.sleep(1)
    elapsed = time.monotonic() - t0
    return {
        "idx": idx,
        "task_id": task_id,
        "success": False,
        "seconds": round(elapsed, 2),
        "audios": 0,
        "error": "Poll timed out",
    }


async def run_test(num):
    async with aiohttp.ClientSession() as session:
        # Phase 1: queue all requests (non-blocking, fast)
        queue_tasks = []
        for i in range(num):
            uid = random.choice(STUDENT_IDS)
            queue_tasks.append(asyncio.create_task(queue_one_shot(session, uid, i + 1)))

        print(f"  Queuing {num} requests to {CUSTOM_API}/one-shot ...")
        queued = await asyncio.gather(*queue_tasks)

        # Show queue results
        ok = [q for q in queued if q["task_id"]]
        failed_queue = [q for q in queued if not q["task_id"]]
        print(f"  Queued: {len(ok)} ✅  Failed: {len(failed_queue)} ❌")
        print(f"  Queue time: max {max(q['queue_seconds'] for q in queued):.3f}s")
        print()

        if not ok:
            print("  No tasks queued — aborting.")
            return

        # Phase 2: poll all tasks concurrently
        print(f"  Polling {len(ok)} tasks for completion...")
        print()

        poll_tasks = [
            asyncio.create_task(poll_task(session, q["task_id"], q["idx"]))
            for q in ok
        ]

        results = [None] * num
        for i, coro in enumerate(asyncio.as_completed(poll_tasks), 1):
            result = await coro
            results[result["idx"] - 1] = result
            status = "✅" if result["success"] else "❌"
            print(f"  [{i}/{len(ok)}] {status} #{result['idx']} "
                  f"{result['seconds']}s audio={result.get('audios', 0)}", flush=True)

    total = max(r["seconds"] for r in results if r)

    success = [r for r in results if r and r["success"]]
    failed = [r for r in results if r and not r["success"]]
    times = [r["seconds"] for r in results if r]

    print()
    print("=" * 60)
    print("  RESULTS")
    print("=" * 60)
    print(f"  Total:     {num} requests")
    print(f"  Queued:    {len(ok)}")
    print(f"  Success:   {len(success)}")
    print(f"  Failed:    {len(failed)}")
    print(f"  Wall time: {total:.1f}s ({total/60:.1f} min)")
    print(f"  Throughput: {num / total:.2f} req/s")
    print(f"  Avg latency: {sum(times) / len(times):.1f}s")
    print(f"  Min: {min(times):.1f}s | Max: {max(times):.1f}s")
    if len(times) > 1:
        sorted_t = sorted(times)
        p50 = sorted_t[len(sorted_t) // 2]
        p95 = sorted_t[int(len(sorted_t) * 0.95)]
        p99 = sorted_t[int(len(sorted_t) * 0.99)]
        print(f"  P50: {p50:.1f}s | P95: {p95:.1f}s | P99: {p99:.1f}s")

    print()
    print("  By student:")
    by_student = {}
    for r in results:
        if not r:
            continue
        sid = r.get("user_id", "?")
        by_student.setdefault(sid, {"total": 0, "success": 0, "failed": 0})
        by_student[sid]["total"] += 1
        if r["success"]:
            by_student[sid]["success"] += 1
        else:
            by_student[sid]["failed"] += 1
    for sid in sorted(by_student):
        s = by_student[sid]
        print(f"    Student {sid}: {s['total']} req ({s['success']} ✅, {s['failed']} ❌)")

    if failed:
        print()
        print("  Sample failures:")
        for f in failed[:5]:
            print(f"    #{f['idx']}: {f.get('error', '?')}")
    print("=" * 60)

    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    report_path = os.path.join(os.path.dirname(__file__), f"report_queue_{ts}.json")
    with open(report_path, "w") as f:
        json.dump({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "num_requests": num,
            "queued": len(ok),
            "total_seconds": round(total, 2),
            "success": len(success),
            "failed": len(failed),
            "avg_latency_s": round(sum(times) / len(times), 1) if times else None,
            "min_latency_s": min(times) if times else None,
            "max_latency_s": max(times) if times else None,
            "p50_s": round(sorted(times)[len(times) // 2], 1) if len(times) > 1 else None,
            "p95_s": round(sorted(times)[int(len(times) * 0.95)], 1) if len(times) > 1 else None,
            "p99_s": round(sorted(times)[int(len(times) * 0.99)], 1) if len(times) > 1 else None,
            "by_student": {str(k): v for k, v in sorted(by_student.items())},
        }, f, indent=2)
    print(f"\n  Report: {report_path}")


def main():
    num = int(sys.argv[1]) if len(sys.argv) > 1 else 100

    print("=" * 60)
    print("  PRODUCTION LOAD TEST (non-blocking + poll)")
    print(f"  {num} requests to {CUSTOM_API}/one-shot")
    print(f"  Started: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}")
    print("=" * 60)
    print()

    asyncio.run(run_test(num))


if __name__ == "__main__":
    main()
