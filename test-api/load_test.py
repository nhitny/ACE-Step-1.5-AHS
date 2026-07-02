"""Load test for admin-manager: simulate 100 music API requests.

Usage:
    uv run python test-api/load_test.py [num_requests]

Requires admin-manager backend running on http://localhost:4000.
Output: test-api/report_{timestamp}.json + console summary
"""

import asyncio
import json
import os
import random
import sqlite3
import sys
import time
import urllib.request
from datetime import datetime, timezone

ADMIN_API = "http://localhost:4000"
USERNAME = "admin"
PASSWORD = "admin123"
DB_PATH = os.path.join(os.path.dirname(__file__), "..", "admin-manager", "backend", "admin.db")

STUDENT_IDS = [1, 2, 3, 4, 5]

PROMPTS = [
    "Create an epic cyberpunk synthwave song about hope and discovery, with female vocals, piano accompaniment, fast tempo and powerful emotional style.",
    "A happy pop song about summer vacation and friendship",
    "Create a sad piano ballad about losing a loved one, with soft vocals and gentle strings",
    "An energetic EDM track with heavy bass drops and synthesizer melodies",
    "Create a relaxing lo-fi hip hop beat for studying, with jazz samples and soft drums",
    "A romantic acoustic guitar song about first love under the moonlight",
    "Create an orchestral cinematic piece inspired by space exploration, with epic brass and strings",
    "A funky disco track with groovy bassline and brass section",
    "Create a traditional Vietnamese folk song with modern elements, using dan bau and piano",
    "A motivational rock anthem about never giving up, with powerful vocals and electric guitar solo",
    "A dreamy ambient track with nature sounds, soft pads, and gentle melodies",
    "A catchy K-pop inspired dance song with upbeat rhythm and bright synth melodies",
    "A mysterious dark ambient track perfect for horror game soundtrack",
    "A reggae song about peace and love with laid-back rhythm and guitar strums",
    "An uplifting gospel choir piece with organ accompaniment and powerful harmonies",
]

END_DATA = (
    "https://pub-362eb240c0ad452daaee972e0e373559.r2.dev/sample/ACE_Step_1.5_output.mp3"
)


def get_token():
    req = urllib.request.Request(
        f"{ADMIN_API}/api/login",
        data=json.dumps({"username": USERNAME, "password": PASSWORD}).encode(),
        headers={"Content-Type": "application/json"},
    )
    data = json.loads(urllib.request.urlopen(req).read())
    return data["token"]


def clear_jobs():
    print("  Clearing old jobs...")
    db = sqlite3.connect(DB_PATH)
    count_before = db.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]
    db.execute("DELETE FROM jobs")
    db.commit()
    db.close()
    print(f"  Cleared {count_before} old jobs.")


def make_job_payload(user_id):
    return {
        "query": random.choice(PROMPTS),
        "instrumental": random.choice([True, False]),
        "vocal_language": random.choice(["en", "vi", "ko", "ja"]),
        "duration": random.choice([15, 30, 45, 60]),
        "thinking": True,
        "batch_size": 1,
        "audio_format": "mp3",
    }


async def submit_job(session, token, user_id):
    import aiohttp

    payload = make_job_payload(user_id)
    body = {
        "user_id": str(user_id),
        "request_body": json.dumps(payload),
        "response_body": "",
        "status": "PROCESSING",
        "endpoint": "/one-shot",
        "error_message": "",
        "processing_time": 0,
    }
    start = time.monotonic()
    async with session.post(
        f"{ADMIN_API}/api/jobs",
        json=body,
        headers={"Authorization": f"Bearer {token}"},
    ) as resp:
        elapsed = time.monotonic() - start
        data = await resp.json()
        return {
            "job_id": data.get("id"),
            "user_id": user_id,
            "submit_ms": round(elapsed * 1000, 1),
            "status": resp.status,
        }


async def complete_job(session, token, job_id, user_id):
    import aiohttp

    processing_time = round(random.uniform(5.0, 60.0), 2)
    status = random.choices(["SUCCESS", "FAILED"], weights=[90, 10], k=1)[0]

    body = {
        "status": status,
        "processing_time": processing_time,
        "response_body": json.dumps({
            "status": "success" if status == "SUCCESS" else "error",
            "audio_url": END_DATA if status == "SUCCESS" else "",
            "error": "" if status == "SUCCESS" else random.choice(["GPU OOM", "Timeout", "Invalid prompt"]),
        }),
        "error_message": "" if status == "SUCCESS" else "Simulated error for load test",
    }
    start = time.monotonic()
    async with session.put(
        f"{ADMIN_API}/api/jobs/{job_id}",
        json=body,
        headers={"Authorization": f"Bearer {token}"},
    ) as resp:
        elapsed = time.monotonic() - start
        return {
            "job_id": job_id,
            "user_id": user_id,
            "processing_time": processing_time,
            "status": status,
            "update_ms": round(elapsed * 1000, 1),
        }


async def run_test(num_requests=100):
    import aiohttp

    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    print("=" * 60)
    print("  ADMIN-MANAGER LOAD TEST")
    print(f"  {num_requests} requests")
    print(f"  Started: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}")
    print("=" * 60)
    print()

    print("[1/4] Authenticating...")
    token = get_token()
    print("  OK")

    print()
    print("[2/4] Clearing old logs...")
    clear_jobs()

    print()
    print(f"[3/4] Submitting {num_requests} jobs...")
    async with aiohttp.ClientSession() as session:
        submit_tasks = [submit_job(session, token, random.choice(STUDENT_IDS)) for _ in range(num_requests)]

        t0 = time.monotonic()
        submit_results = await asyncio.gather(*submit_tasks)
        total_submit = time.monotonic() - t0

        success_submits = [r for r in submit_results if r["status"] == 200]
        failed_submits = [r for r in submit_results if r["status"] != 200]
        submit_times = [r["submit_ms"] for r in success_submits]

        print(f"  Submitted: {len(success_submits)}/{num_requests} successful")
        if failed_submits:
            print(f"  Failed: {len(failed_submits)} (status codes: {set(r['status'] for r in failed_submits)})")
        print(f"  Total time: {total_submit:.2f}s")
        print(f"  Throughput: {num_requests / total_submit:.1f} req/s")
        print(f"  Avg submit latency: {sum(submit_times) / len(submit_times):.1f}ms")
        print(f"  Min submit: {min(submit_times):.1f}ms | Max submit: {max(submit_times):.1f}ms")
        if len(submit_times) > 1:
            sorted_t = sorted(submit_times)
            p50 = sorted_t[len(sorted_t) // 2]
            p95 = sorted_t[int(len(sorted_t) * 0.95)]
            p99 = sorted_t[int(len(sorted_t) * 0.99)]
            print(f"  P50: {p50:.1f}ms | P95: {p95:.1f}ms | P99: {p99:.1f}ms")

        print()
        print(f"[4/4] Completing {len(success_submits)} jobs...")
        complete_tasks = [
            complete_job(session, token, r["job_id"], r["user_id"])
            for r in success_submits
        ]

        t0 = time.monotonic()
        complete_results = await asyncio.gather(*complete_tasks)
        total_complete = time.monotonic() - t0

        successful = [r for r in complete_results if r["status"] == "SUCCESS"]
        failed = [r for r in complete_results if r["status"] == "FAILED"]
        sim_times = [r["processing_time"] for r in complete_results]

        print(f"  Completed: {len(complete_results)} jobs")
        print(f"  Success: {len(successful)} | Failed: {len(failed)}")
        print(f"  Total update time: {total_complete:.2f}s")
        print(f"  Avg update latency: {sum(r['update_ms'] for r in complete_results) / len(complete_results):.1f}ms")

        print(f"  Simulated processing time:")
        print(f"    Avg: {sum(sim_times) / len(sim_times):.1f}s")
        print(f"    Min: {min(sim_times):.1f}s | Max: {max(sim_times):.1f}s")

        print()
        print("=" * 60)
        print("  RESULTS BY STUDENT")
        print("=" * 60)
        student_counts: dict = {}
        for r in complete_results:
            sid = r["user_id"]
            if sid not in student_counts:
                student_counts[sid] = {"total": 0, "success": 0, "failed": 0, "total_time": 0}
            student_counts[sid]["total"] += 1
            student_counts[sid]["total_time"] += r["processing_time"]
            if r["status"] == "SUCCESS":
                student_counts[sid]["success"] += 1
            else:
                student_counts[sid]["failed"] += 1

        for sid in sorted(student_counts.keys()):
            sc = student_counts[sid]
            avg_t = sc["total_time"] / sc["total"]
            print(f"  Student {sid}: {sc['total']} req ({sc['success']} ok, {sc['failed']} fail) avg {avg_t:.1f}s")

        print()
        print("=" * 60)
        print("  SUMMARY")
        print("=" * 60)
        print(f"  Total requests:       {num_requests}")
        print(f"  Submit throughput:    {num_requests / total_submit:.1f} req/s ({total_submit:.2f}s)")
        print(f"  Update throughput:    {len(complete_results) / total_complete:.1f} req/s ({total_complete:.2f}s)")
        print(f"  Avg submit latency:   {sum(submit_times) / len(submit_times):.1f}ms")
        print(f"  Avg update latency:   {sum(r['update_ms'] for r in complete_results) / len(complete_results):.1f}ms")
        print(f"  Avg processing (sim): {sum(sim_times) / len(sim_times):.1f}s")
        print(f"  Success rate:         {len(successful)}/{len(complete_results)} ({100 * len(successful) // len(complete_results)}%)")
        print("=" * 60)

        report = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "num_requests": num_requests,
            "submit": {
                "total_seconds": round(total_submit, 2),
                "throughput_req_per_s": round(num_requests / total_submit, 1),
                "avg_latency_ms": round(sum(submit_times) / len(submit_times), 1),
                "min_latency_ms": min(submit_times),
                "max_latency_ms": max(submit_times),
                "p50_ms": round(sorted(submit_times)[len(submit_times) // 2], 1),
                "p95_ms": round(sorted(submit_times)[int(len(submit_times) * 0.95)], 1),
                "p99_ms": round(sorted(submit_times)[int(len(submit_times) * 0.99)], 1) if len(submit_times) > 1 else None,
            },
            "completion": {
                "total_seconds": round(total_complete, 2),
                "throughput_req_per_s": round(len(complete_results) / total_complete, 1),
                "avg_update_latency_ms": round(sum(r["update_ms"] for r in complete_results) / len(complete_results), 1),
            },
            "results": {
                "total": len(complete_results),
                "success": len(successful),
                "failed": len(failed),
                "success_rate_pct": round(100 * len(successful) / len(complete_results), 1),
                "avg_processing_seconds": round(sum(sim_times) / len(sim_times), 1),
            },
            "by_student": {
                str(sid): sc for sid, sc in sorted(student_counts.items())
            },
        }

        report_path = os.path.join(os.path.dirname(__file__), f"report_{ts}.json")
        with open(report_path, "w") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
        print(f"\n  Report saved: {report_path}")


def main():
    num = int(sys.argv[1]) if len(sys.argv) > 1 else 100
    asyncio.run(run_test(num))


if __name__ == "__main__":
    main()
