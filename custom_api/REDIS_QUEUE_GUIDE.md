# Redis Queue Guide for `custom_api_v2.py`

This guide explains how Redis is used by `custom_api/custom_api_v2.py`, how to run the upgraded API on port `9064`, and how to test the queue without touching the demo already running on `9063`.

## Why Redis Is Used

Music generation is slow and heavy. If many users call `/one-shot` at the same time, the API should not try to generate all songs inside the HTTP request at once.

The Redis flow is:

1. Client sends `POST /one-shot`.
2. API creates a `task_id`.
3. API stores task metadata in Redis.
4. API pushes the `task_id` into a Redis list queue.
5. API immediately returns `{ "task_id": "...", "status": "queued" }`.
6. A background worker reads task IDs from Redis one by one.
7. The worker generates music.
8. The worker writes final `done` or `failed` status back to Redis.
9. Client checks result with `GET /task/{task_id}`.

This keeps request submission fast even when generation takes a long time.

## Redis Keys

`custom_api_v2.py` uses these environment variables:

```bash
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_DB=0
REDIS_PASSWORD=
REDIS_QUEUE_KEY=acestep:one-shot:queue
REDIS_TASK_KEY_PREFIX=acestep:one-shot:task:
REDIS_TASK_TTL_SECONDS=86400
```

Default behavior:

- Queue list key: `acestep:one-shot:queue`
- Task data key: `acestep:one-shot:task:<task_id>`
- Task status expires after `86400` seconds, which is 24 hours.

## Start Redis

If Redis is already installed on the server:

```bash
redis-server
```

In another terminal, check Redis:

```bash
redis-cli ping
```

Expected output:

```text
PONG
```

If using Docker:

```bash
docker run --name acestep-redis -p 6379:6379 redis:7
```

## Run API on Port 9064

Use port `9064` so it does not conflict with the existing demo on `9063`.

```bash
cd /workspace/nhitny/ACE-Step-1.5
API_PORT=9064 REDIS_HOST=localhost REDIS_PORT=6379 uv run python custom_api/custom_api_v2.py
```

If you are testing only startup/queue behavior and do not want to load models:

```bash
cd /workspace/nhitny/ACE-Step-1.5
ACESTEP_SKIP_MODELS=1 API_PORT=9064 REDIS_HOST=localhost REDIS_PORT=6379 uv run python custom_api/custom_api_v2.py
```

Important: with `ACESTEP_SKIP_MODELS=1`, `/one-shot` will return `503 Models not ready yet`. That mode is useful only to check Redis startup, not real generation.

## Submit One Task

```bash
curl -X POST http://localhost:9064/one-shot \
  -H "Content-Type: application/json" \
  -d '{
    "query": "a calm piano melody",
    "user_id": "1",
    "duration": 10,
    "batch_size": 1,
    "audio_format": "mp3"
  }'
```

Expected response shape:

```json
{
  "task_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  "status": "queued"
}
```

## Poll Task Status

Replace `<task_id>` with the value returned from `/one-shot`.

```bash
curl http://localhost:9064/task/<task_id>
```

Possible statuses:

- `queued`: task is in Redis and waiting for the worker.
- `processing`: worker picked up the task and is generating music.
- `done`: generation finished successfully.
- `failed`: generation failed.

Example `done` response:

```json
{
  "task_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  "status": "done",
  "result": {
    "caption": "...",
    "lyrics": "...",
    "bpm": 120,
    "audios": [
      {
        "path": "/outputs/generated/...",
        "key": "...",
        "sample_rate": 48000
      }
    ],
    "success": true
  }
}
```

## Test Multiple Requests

Edit `test-api/real_load_test.py` and set:

```python
CUSTOM_API = "http://localhost:9064"
```

Then run:

```bash
cd /workspace/nhitny/ACE-Step-1.5
uv run python test-api/real_load_test.py 10
```

This sends 10 concurrent `/one-shot` requests, then polls each task until it finishes.

## Unit Test Redis Queue Logic

This test does not need a real Redis server. It uses a fake in-memory Redis client to verify queue behavior.

```bash
cd /workspace/nhitny/ACE-Step-1.5
python3 -m unittest test-api/redis_queue_test.py
```

It checks:

- `_queue_insert()` stores task data and pushes the task ID into the queue.
- `_queue_get_pending()` pops the next task and marks it `processing`.
- `_queue_update()` stores final `done` or `failed` result.

## Useful Redis Debug Commands

Show queue length:

```bash
redis-cli LLEN acestep:one-shot:queue
```

Show queued task IDs:

```bash
redis-cli LRANGE acestep:one-shot:queue 0 -1
```

Show one task payload:

```bash
redis-cli GET acestep:one-shot:task:<task_id>
```

Delete all test queue data:

```bash
redis-cli DEL acestep:one-shot:queue
redis-cli --scan --pattern 'acestep:one-shot:task:*' | xargs -r redis-cli DEL
```

Be careful with delete commands on production Redis.

## Mental Model

Think of Redis as a small shared notebook:

- The queue list says which task should run next.
- Each task key stores the current status and final result.
- The API writes new work into Redis.
- The worker reads work from Redis.
- The frontend or tester reads status from Redis through `/task/{task_id}`.

This is why many users can submit requests at once without making every HTTP request wait for music generation.
