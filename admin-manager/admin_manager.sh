#!/bin/bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
BACKEND_LOG="$BACKEND_DIR/server.log"
FRONTEND_LOG="$FRONTEND_DIR/server.log"
LOG_ARCHIVE_DIR="$ROOT_DIR/log_archive"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"

archive_log() {
  local source_file="$1"
  local target_name="$2"
  mkdir -p "$LOG_ARCHIVE_DIR"
  if [ -f "$source_file" ] && [ -s "$source_file" ]; then
    cp "$source_file" "$LOG_ARCHIVE_DIR/${target_name}_$TIMESTAMP.log"
  fi
}

cleanup_old_builds() {
  find "$FRONTEND_DIR" -maxdepth 1 \(     -name ".next_old*" -o     -name "out_old*" -o     -name ".next_stale_*" -o     -name ".next-prod"   \) -exec rm -rf {} + 2>/dev/null || true
}

echo "[0/5] Archiving current logs..."
archive_log "$BACKEND_LOG" "backend_server"
archive_log "$FRONTEND_LOG" "frontend_server"

echo "[1/5] Cleaning old frontend build directories..."
cleanup_old_builds

echo "[2/5] Restarting admin-manager backend..."
bash "$BACKEND_DIR/stop_backend.sh" >/dev/null 2>&1 || true
bash "$BACKEND_DIR/start_backend.sh"

echo "[3/5] Stopping old frontend processes..."
pkill -f "serve_static.py --host 0.0.0.0 --port 9090 --dir out" >/dev/null 2>&1 || true
pkill -f "next start -H 0.0.0.0 -p 9090" >/dev/null 2>&1 || true
pkill -f "next dev -H 0.0.0.0 -p 9090" >/dev/null 2>&1 || true

echo "[4/5] Building frontend..."
cd "$FRONTEND_DIR"
mv .next ".next_old_$(date +%Y%m%d_%H%M%S)" 2>/dev/null || true
mv out "out_old_$(date +%Y%m%d_%H%M%S)" 2>/dev/null || true
npm run build

echo "[4.5/5] Syncing static assets..."
mkdir -p "$FRONTEND_DIR/out/_next/static"
cp -R "$FRONTEND_DIR/.next/static/." "$FRONTEND_DIR/out/_next/static/"

echo "[5/5] Starting frontend on :9090..."
setsid bash -lc "cd '$FRONTEND_DIR' && exec python3 serve_static.py --host 0.0.0.0 --port 9090 --dir out >> '$FRONTEND_LOG' 2>&1" </dev/null >/dev/null 2>&1 &
echo $! > "$FRONTEND_DIR/frontend.pid"
sleep 2

echo
echo "Admin-manager started."
echo "Frontend: http://127.0.0.1:9090/summer/ai-agent-roleplay/admin/"
echo "Backend:  http://127.0.0.1:9012/health"
echo "Log archive: $LOG_ARCHIVE_DIR"
echo
echo "Quick checks:"
echo "  curl -I http://127.0.0.1:9090/summer/ai-agent-roleplay/admin/"
echo "  curl -I http://127.0.0.1:9012/health"
