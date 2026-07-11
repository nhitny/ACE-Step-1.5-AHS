#!/bin/bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Stop backend using its own script
bash "$DIR/backend/stop_backend.sh"

# Kill frontend
if [ -f "$DIR/frontend.pid" ]; then
  kill "$(cat "$DIR/frontend.pid")" 2>/dev/null && rm "$DIR/frontend.pid"
fi
kill -9 "$(ps aux | grep 'next-server' | grep -v grep | awk '{print $2}')" 2>/dev/null || true
echo "Stopped."
