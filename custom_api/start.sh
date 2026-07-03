#!/bin/bash
# ACE-Step — chạy API daemon (port 9063, GPU 6, SQLite queue)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_FILE="$SCRIPT_DIR/api.log"
ADMIN_BACKEND_URL="${ADMIN_BACKEND_URL:-http://localhost:4000}"
ADMIN_TOKEN="${ADMIN_TOKEN:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwidXNlcm5hbWUiOiJhZG1pbiIsImlhdCI6MTc4MjgxMDQzMSwiZXhwIjoxODE0MzQ2NDMxfQ.Oj-v1EMvMvcx58c8SWeZ3jjUFAy8TiR21MNk_J-9NRE}"

echo "=== ACE-Step API ==="
echo "  Port 9063 | GPU 6 | SQLite queue"
echo "  Log: $LOG_FILE"

# Kill old server (SIGTERM + SIGKILL fallback)
pkill -f "custom_api/custom_api.py" 2>/dev/null || true
sleep 2
# Force kill if still alive
pkill -9 -f "custom_api/custom_api.py" 2>/dev/null || true
sleep 1
rm -f "$SCRIPT_DIR/task_queue.db"
> "$LOG_FILE"

nohup env CUDA_VISIBLE_DEVICES=6 ADMIN_BACKEND_URL="$ADMIN_BACKEND_URL" ADMIN_TOKEN="$ADMIN_TOKEN" \
  uv run python "$PROJECT_ROOT/custom_api/custom_api.py" \
  >> "$LOG_FILE" 2>&1 &

echo "  PID: $!"
  echo "  Waiting 40-60s for server ready..."
echo ""

# Wait for server health
for i in $(seq 1 60); do
  status=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:9063/health 2>/dev/null)
  if [ "$status" = "200" ]; then
    echo "  Server ready after ${i}s! �"
    break
  fi
  if [ "$status" = "503" ]; then
    echo -n "."
    sleep 1
    continue
  fi
  sleep 1
done
echo "  Logs: tail -f $LOG_FILE"
