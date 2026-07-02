#!/bin/bash
# Start admin-manager (backend + frontend)
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting admin-manager backend on :4000..."
nohup node "$DIR/backend/server.js" >> "$DIR/backend/server.log" 2>&1 &
echo $! > "$DIR/backend.pid"
sleep 2

# Seed admin + students
curl -s -X POST http://localhost:4000/api/seed -H "Content-Type: application/json" -d '{}' > /dev/null
TOKEN=$(curl -s -X POST http://localhost:4000/api/login -H "Content-Type: application/json" -d '{"username":"admin","password":"admin123"}' | python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
if [ -n "$TOKEN" ]; then
  curl -s -X POST http://localhost:4000/api/seed-students \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $TOKEN" \
    -d @- > /dev/null <<'JSON'
{"students":[
  {"id":1,"full_name":"Nguyễn Văn An","birth_date":"2012-03-15","class_name":"7A","school":"Trường Tiểu học AI Explorer","school_year":"2025 - 2026"},
  {"id":2,"full_name":"Trần Thị Bình","birth_date":"2011-07-22","class_name":"8B","school":"Trường Trung học AILAB","school_year":"2025 - 2026"},
  {"id":3,"full_name":"Lê Văn Cường","birth_date":"2013-01-10","class_name":"6C","school":"Trường Tiểu học AI Explorer","school_year":"2025 - 2026"},
  {"id":4,"full_name":"Phạm Thị Dung","birth_date":"2012-11-05","class_name":"7A","school":"Trường Tiểu học AI Explorer","school_year":"2025 - 2026"},
  {"id":5,"full_name":"Hoàng Văn Em","birth_date":"2011-05-18","class_name":"8A","school":"Trường Trung học AILAB","school_year":"2025 - 2026"}
]}
JSON
fi

echo "Starting admin-manager frontend on :3001..."
nohup npx --prefix "$DIR/frontend" next dev -p 3001 >> "$DIR/frontend/server.log" 2>&1 &
echo $! > "$DIR/frontend.pid"

echo ""
echo "=================================="
echo "  Admin: http://localhost:3001"
echo "  Login: admin / admin123"
echo "=================================="
