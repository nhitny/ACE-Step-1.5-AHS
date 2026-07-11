#!/bin/bash
set -e

cd "$(dirname "$0")/.."

LOG_FILE="custom_api/server.log"
mkdir -p "$(dirname "$LOG_FILE")"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== start_v2.sh =====" | tee -a "$LOG_FILE"

# Start Redis with Docker if not already running
if ! docker ps --format "{{.Names}}" | grep -q acestep-redis; then
    echo "[start] Starting Redis..." | tee -a "$LOG_FILE"
    docker run -d --name acestep-redis -p 6379:6379 redis:7 | tee -a "$LOG_FILE"
fi

# Clear old SQLite queue
rm -f custom_api/task_queue.db
echo "[start] Cleared old task queue" | tee -a "$LOG_FILE"

# Start custom API v2
echo "[start] Starting custom_api_v2.py..." | tee -a "$LOG_FILE"
ADMIN_BACKEND_URL="http://localhost:9012" ADMIN_TOKEN="ace-step-internal-key-2024" CUDA_VISIBLE_DEVICES=4 uv run python custom_api/custom_api_v2.py 2>&1 | tee -a "$LOG_FILE"
