#!/bin/bash
# ACE-Step — chạy API dưới dạng daemon (background)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_FILE="$SCRIPT_DIR/api.log"
ADMIN_BACKEND_URL="${ADMIN_BACKEND_URL:-http://localhost:4000}"
ADMIN_TOKEN="${ADMIN_TOKEN:-eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwidXNlcm5hbWUiOiJhZG1pbiIsImlhdCI6MTc4MjgxMDQzMSwiZXhwIjoxODE0MzQ2NDMxfQ.Oj-v1EMvMvcx58c8SWeZ3jjUFAy8TiR21MNk_J-9NRE}"

echo "🚀 ACE-Step API Starting... (daemon)"
echo "   Port 9063  |  GPU 5"
echo "   Log: $LOG_FILE"
echo "   Admin: $ADMIN_BACKEND_URL"

# Kill cũ nếu có
pkill -f "custom_api/custom_api.py" 2>/dev/null || true
sleep 1

# Chạy background, log ra file
nohup env CUDA_VISIBLE_DEVICES=6 ADMIN_BACKEND_URL="$ADMIN_BACKEND_URL" ADMIN_TOKEN="$ADMIN_TOKEN" \
    uv run python "$PROJECT_ROOT/custom_api/custom_api.py" \
    >> "$LOG_FILE" 2>&1 &
