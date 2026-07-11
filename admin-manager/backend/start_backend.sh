#!/bin/bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_PORT=${BACKEND_PORT:-9012}

# Install Python dependencies if needed
if [ ! -d "$DIR/.venv" ]; then
  echo "Installing Python dependencies..."
  python3 -m venv "$DIR/.venv"
  "$DIR/.venv/bin/pip" install -q -r "$DIR/requirements.txt"
fi

echo "Starting admin-manager backend on :$BACKEND_PORT..."
setsid bash -lc "cd '$DIR' && exec '$DIR/.venv/bin/uvicorn' main:app --host 0.0.0.0 --port $BACKEND_PORT >> '$DIR/server.log' 2>&1" </dev/null >/dev/null 2>&1 &
echo $! > "$DIR/backend.pid"
sleep 3

# Seed admin only
curl -s -X POST "http://localhost:${BACKEND_PORT}/api/seed" \
  -H "Content-Type: application/json" \
  -d '{}' > /dev/null || true

echo "Backend started (PID $(cat "$DIR/backend.pid"))."
