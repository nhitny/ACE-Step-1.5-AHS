#!/bin/bash
# Start admin-manager for LAN access on 192.168.1.252
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_PORT=9012
FRONTEND_PORT=9090
HOST_IP="192.168.1.252"

# Stop previous instances to avoid port conflicts.
bash "$DIR/stop.sh" >/dev/null 2>&1 || true
rm -f "$DIR/backend.pid" "$DIR/frontend.pid"

# Start backend using its own script
bash "$DIR/backend/start_backend.sh"

# Build frontend only if not already built
if [ ! -f "$DIR/frontend/.next/BUILD_ID" ]; then
  echo "Building admin-manager frontend for production..."
  (
    cd "$DIR/frontend" || exit 1
    npm run build >> "$DIR/frontend/server.log" 2>&1
  ) || {
    echo "Frontend build failed. Check: $DIR/frontend/server.log"
    exit 1
  }
else
  echo "Frontend already built, skipping build..."
fi

echo "Starting admin-manager frontend on :$FRONTEND_PORT..."
setsid bash -lc "cd '$DIR/frontend' && exec npx next start -H 0.0.0.0 -p '$FRONTEND_PORT' >> '$DIR/frontend/server.log' 2>&1" </dev/null >/dev/null 2>&1 &
echo $! > "$DIR/frontend.pid"

echo ""
echo "=================================="
echo "  Admin LAN: http://${HOST_IP}:${FRONTEND_PORT}"
echo "  Admin local: http://localhost:${FRONTEND_PORT}"
echo "  Login: admin / admin123"
echo "=================================="
echo ""
echo "Logs:"
echo "  Backend: $DIR/backend/server.log"
echo "  Frontend: $DIR/frontend/server.log"
