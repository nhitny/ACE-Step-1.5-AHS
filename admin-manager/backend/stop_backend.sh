#!/bin/bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Kill by PID file
if [ -f "$DIR/backend.pid" ]; then
  kill "$(cat "$DIR/backend.pid")" 2>/dev/null && rm "$DIR/backend.pid"
fi

# Kill by process name pattern
kill -9 "$(ps aux | grep 'uvicorn main:app' | grep -v grep | awk '{print $2}')" 2>/dev/null || true
echo "Backend stopped."
