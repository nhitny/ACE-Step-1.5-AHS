#!/bin/bash
# Quick load test: Simulate music API requests to admin-manager
# Usage: bash test-api/load_test.sh [num_requests]
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
NUM="${1:-100}"
ADMIN="http://localhost:4000"
PASS="admin123"

echo "=============================================="
echo "  ADMIN-MANAGER QUICK LOAD TEST"
echo "  $NUM requests"
echo "=============================================="
echo ""

# 1. Login
echo "[1/3] Login..."
TOKEN=$(curl -s -X POST "$ADMIN/api/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}' | python3 -c "
import sys,json
print(json.load(sys.stdin).get('token',''))
")
echo "  OK"

# 2. Clear old jobs
echo "[2/3] Clear old jobs..."
BEFORE=$(sqlite3 "$DIR/../admin-manager/backend/admin.db" "SELECT COUNT(*) FROM jobs")
sqlite3 "$DIR/../admin-manager/backend/admin.db" "DELETE FROM jobs"
echo "  Cleared $BEFORE jobs"

# 3. Submit N jobs in parallel
echo "[3/3] Submitting $NUM jobs..."

# Build JSON request bodies and submit via curl in parallel
START=$(date +%s%N)
for i in $(seq 1 $NUM); do
  USER_ID=$(( (i % 5) + 1 ))
  DUR=$(( (i % 4 + 1) * 15 ))
  LANG="en"
  [[ $(( i % 4 )) -eq 1 ]] && LANG="vi"
  [[ $(( i % 4 )) -eq 2 ]] && LANG="ko"
  [[ $(( i % 4 )) -eq 3 ]] && LANG="ja"

  QUERY='"a test song"'
  case $(( i % 5 )) in
    0) QUERY='"Create an epic synthwave track"';;
    1) QUERY='"A happy pop song about summer"';;
    2) QUERY='"A sad piano ballad about memories"';;
    3) QUERY='"An energetic EDM track with bass"';;
    4) QUERY='"A relaxing lo-fi beat"';;
  esac

  curl -s -X POST "$ADMIN/api/jobs" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{
      \"user_id\": \"$USER_ID\",
      \"request_body\": \"{\\\"query\\\":$QUERY,\\\"duration\\\":$DUR,\\\"vocal_language\\\":\\\"$LANG\\\"}\",
      \"status\": \"PROCESSING\",
      \"endpoint\": \"/one-shot\",
      \"processing_time\": 0
    }" > /dev/null &
done

wait
END=$(date +%s%N)
ELAPSED=$(( (END - START) / 1000000 ))
echo "  Submitted $NUM jobs in $((ELAPSED / 1000)).$((ELAPSED % 1000))s"
echo "  Throughput: $(( NUM * 1000 / ELAPSED )) req/s"

echo ""
echo "=============================================="
echo "  DONE"
echo "  Total: $NUM jobs submitted"
echo "  Time:  $((ELAPSED / 1000)).$((ELAPSED % 1000))s"
echo "=============================================="
