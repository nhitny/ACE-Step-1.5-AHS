#!/bin/bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_PORT=${FRONTEND_PORT:-9090}

echo "Starting admin-manager frontend on :$FRONTEND_PORT..."
cd "$DIR" && ADMIN_API_URL="http://localhost:9012" NEXT_TELEMETRY_DISABLED=1 setsid npx next dev -H 0.0.0.0 -p $FRONTEND_PORT > "$DIR/server.log" 2>&1 &
echo $! > "$DIR/frontend.pid"
sleep 5
echo "Frontend started (PID $(cat "$DIR/frontend.pid"))."
