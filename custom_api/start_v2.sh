#!/bin/bash
set -e

cd "$(dirname "$0")/.."

# Start Redis with Docker if not already running
if ! docker ps --format "{{.Names}}" | grep -q acestep-redis; then
    echo "[start] Starting Redis..."
    docker run -d --name acestep-redis -p 6379:6379 redis:7
fi

# Clear old SQLite queue
rm -f custom_api/task_queue.db
echo "[start] Cleared old task queue"

# Start custom API v2
echo "[start] Starting custom_api_v2.py..."
ADMIN_BACKEND_URL="http://localhost:9012" ADMIN_TOKEN="ace-step-internal-key-2024" CUDA_VISIBLE_DEVICES=4 uv run python custom_api/custom_api_v2.py
