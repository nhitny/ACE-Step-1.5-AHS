#!/bin/bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for f in backend.pid frontend.pid; do
  if [ -f "$DIR/$f" ]; then
    kill "$(cat "$DIR/$f")" 2>/dev/null && rm "$DIR/$f"
  fi
done
pkill -f "admin-manager/backend/server.js" 2>/dev/null || true
pkill -f "admin-manager/frontend" 2>/dev/null || true
echo "Stopped."
