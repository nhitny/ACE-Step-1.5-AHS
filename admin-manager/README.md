# Admin Manager — Web quản lý API tạo nhạc ACE-Step

Dashboard theo dõi các request gửi đến API tạo nhạc ACE-Step.
Hiển thị ai gửi, gửi lúc nào, endpoint nào, xử lý bao lâu, thành công hay thất bại.

---

## Mục lục

- [Kiến trúc tổng thể](#kiến-trúc-tổng-thể)
- [Luồng dữ liệu chi tiết](#luồng-dữ-liệu-chi-tiết)
- [Các thành phần](#các-thành-phần)
  - [1. custom_api (port 9063)](#1-custom_api-port-9063)
  - [2. Admin-manager Backend (port 9012)](#2-admin-manager-backend-port-9012)
  - [3. Admin-manager Frontend (port 9090)](#3-admin-manager-frontend-port-9090)
  - [4. Summer API (port 9040)](#4-summer-api-port-9040)
- [Cơ chế xác thực nội bộ (Internal Key)](#cơ-chế-xác-thực-nội-bộ-internal-key)
- [Cách chạy lại toàn bộ hệ thống](#cách-chạy-lại-toàn-bộ-hệ-thống)
  - [Khởi động nhanh](#khởi-động-nhanh)
  - [Khởi động từng phần](#khởi-động-từng-phần)
  - [Dừng hệ thống](#dừng-hệ-thống)
- [Kiểm tra hoạt động](#kiểm-tra-hoạt-động)
- [Xem log](#xem-log)
- [Cấu trúc database](#cấu-trúc-database)
- [Các API endpoints](#các-api-endpoints)
- [Troubleshooting](#troubleshooting)

---

## Kiến trúc tổng thể

```
                          ┌──────────────────────────────────────┐
                          │  Summer API                          │
                          │  http://192.168.1.250:9040           │
                          │  (danh sách học sinh)                │
                          └──────────┬───────────────────────────┘
                                     │ GET /api/admin/users
                                     ▼
┌──────────────────────┐  ┌─────────────────────────────────────────────┐
│  Trình duyệt          │  │  Admin-manager                             │
│  (Admin)              │──▶│                                            │
│                      │  │  Frontend (Next.js 14)        :9090        │
│  http://192.168.1.252 │  │    ↓ fetch API                             │
│         :9090         │  │  Backend (Express + SQLite)  :9012        │
│                      │  │    ├─ POST /api/login        (JWT auth)    │
│                      │  │    ├─ GET  /api/dashboard/logs             │
│                      │  │    ├─ GET  /api/dashboard/stats            │
│                      │  │    ├─ GET  /api/jobs          (phân trang) │
│                      │  │    ├─ PUT  /api/jobs/:id                   │
│                      │  │    └─ sync students từ Summer API          │
│                      │  └────────────┬────────────────────────────────┘
│                      │               │ POST/PUT /api/jobs
│                      │               │ (dùng Internal Key thay JWT)
│                      │               ▼
│                      │  ┌─────────────────────────────────────────────┐
│                      │  │  custom_api (FastAPI)        :9063         │
│                      │  │                                            │
│                      │  │  Các endpoint:                             │
│                      │  │  ├─ POST /one-shot  → queue + sinh nhạc   │
│                      │  │  ├─ POST /sample                          │
│                      │  │  ├─ POST /generate                        │
│                      │  │  ├─ POST /format                          │
│                      │  │  ├─ GET  /health                          │
│                      │  │  ├─ GET  /audio/{path}                    │
│                      │  │  └─ GET  /task/{task_id}                  │
│                      │  │                                            │
│                      │  │  Khi nhận request → tự động ghi log       │
│                      │  │  vào admin-manager backend (port 9012)    │
│                      │  └─────────────────────────────────────────────┘
└──────────────────────┘

                              ┌──────────────────────────┐
                              │  Internet                │
                              │                          │
                              │  api.siu.edu.vn          │
                              │  (14.224.208.174)        │
                              │     ↓ NAT                │
                              │  192.168.1.252:9063      │
                              └──────────────────────────┘
```

### Giải thích IP

| Địa chỉ | Vai trò |
|----------|---------|
| `api.siu.edu.vn` (14.224.208.174) | Tên miền public, NAT vào máy chủ này |
| `192.168.1.252` | IP LAN thật của máy chủ |
| `127.0.0.1` / `localhost` | Gọi nội bộ trong máy |
| `192.168.1.250:9040` | Summer API (danh sách học sinh) |

---

## Luồng dữ liệu chi tiết

### Bước 1: Học sinh gửi request

Học sinh truy cập website `ailab.siu.edu.vn`, website gửi POST đến:

```
POST https://api.siu.edu.vn/ai-agent-generate-music/one-shot
Body: { "query": "A happy pop song", "user_id": "1", "duration": 90 }
```

`api.siu.edu.vn` resolve thành IP 14.224.208.174, nhưng máy chủ thật có NAT
nên request chuyển tiếp về `192.168.1.252:9063` — chính là **custom_api**.

### Bước 2: custom_api xử lý và ghi log

Khi custom_api nhận được request:

1. **Tạo job** (`_create_job`):
   - Gọi `POST http://localhost:9012/api/jobs` với `Authorization: Bearer <INTERNAL_KEY>`
   - Admin-manager tạo record trong SQLite, status = `PROCESSING`
   - Trả về `job_id`

2. **Xử lý nhạc**:
   - Nếu endpoint là `/one-shot` → đưa vào hàng đợi SQLite, worker xử lý bất đồng bộ
   - Nếu là `/sample`, `/generate`, `/format` → xử lý đồng bộ

3. **Cập nhật kết quả** (`_finish_job`):
   - Gọi `PUT http://localhost:9012/api/jobs/{job_id}` với status = `SUCCESS` hoặc `FAILED`
   - Kèm `response_body`, `error_message`, `processing_time`

### Bước 3: Admin xem dashboard

Admin mở `http://192.168.1.252:9090`:

- Frontend gọi `GET /api/dashboard/logs` và `GET /api/dashboard/stats` tới backend
- Backend query SQLite, JOIN với bảng `students` để lấy tên học sinh
- Trả về JSON, frontend render thành bảng + biểu đồ

---

## Các thành phần

### 1. custom_api (port 9063)

**File chính**: `custom_api/custom_api_v2.py` (766 dòng)

Là server FastAPI chịu trách nhiệm sinh nhạc bằng model ACE-Step.

**Điểm quan trọng — cơ chế ghi log:**

```python
# custom_api/custom_api_v2.py (dòng 38-39)
ADMIN_BACKEND_URL = os.getenv("ADMIN_BACKEND_URL", "http://localhost:4000")
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "").strip()
```

Hai biến môi trường này quyết định việc ghi log có hoạt động hay không:

- `ADMIN_BACKEND_URL`: URL của admin-manager backend
- `ADMIN_TOKEN`: internal key để xác thực với admin-manager

Nếu `ADMIN_TOKEN` rỗng → `_create_job()` return `None` → **không ghi log**.

**Hàm `_create_job`** (dòng 270-295):
```python
def _create_job(user_id, endpoint, request_body) -> int | None:
    if not user_id or not ADMIN_TOKEN:
        return None                          # ← không có token → bỏ qua
    # POST {ADMIN_BACKEND_URL}/api/jobs với Bearer {ADMIN_TOKEN}
```

**Hàm `_finish_job`** (dòng 298-322):
```python
def _finish_job(job_id, response_body, status, error_message, processing_time):
    if not job_id or not ADMIN_TOKEN:
        return                               # ← không có token → bỏ qua
    # PUT {ADMIN_BACKEND_URL}/api/jobs/{job_id} với Bearer {ADMIN_TOKEN}
```

**Các endpoint hỗ trợ**:

| Endpoint | Phương thức | Mô tả |
|----------|-------------|-------|
| `/one-shot` | POST | Sinh nhạc (hàng đợi bất đồng bộ) |
| `/sample` | POST | Tạo mẫu nhạc (đồng bộ) |
| `/generate` | POST | Sinh nhạc đầy đủ (đồng bộ) |
| `/format` | POST | Format prompt (đồng bộ) |
| `/health` | GET | Kiểm tra health |
| `/audio/{path}` | GET | Lấy file audio |
| `/task/{task_id}` | GET | Poll kết quả /one-shot |

### 2. Admin-manager Backend (port 9012)

**File chính**: `admin-manager/backend/server.js` (399 dòng)

Server Express với SQLite database.

**Auth middleware** (dòng 67-84):
```javascript
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const token = header.split(" ")[1];
  // Cho phép internal key (custom_api tự động ghi log)
  if (token === INTERNAL_KEY) {
    req.user = { id: 0, username: "internal" };
    return next();
  }
  // Hoặc JWT token từ web login
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}
```

Hỗ trợ **2 loại xác thực**:
- **JWT token**: từ web login (admin login)
- **Internal key**: từ custom_api ghi log tự động

### 3. Admin-manager Frontend (port 9090)

**Thư mục**: `admin-manager/frontend/`

Next.js 14 (pages router), gồm các trang:

| Trang | File | Mô tả |
|-------|------|-------|
| Login | `pages/index.js` | Đăng nhập |
| Dashboard | `pages/dashboard.js` | Xem log request (phân trang, filter) |
| Jobs | `pages/jobs.js` | Xem danh sách jobs |
| Job detail | `pages/job/[id].js` | Chi tiết 1 job |

### 4. Summer API (port 9040)

Server riêng tại `192.168.1.250:9040`, cung cấp danh sách học sinh.
Admin-manager tự động sync khi khởi động và khi nhấn nút Sync trên dashboard.

---

## Cơ chế xác thực nội bộ (Internal Key)

### Vấn đề

custom_api cần gọi `POST/PUT /api/jobs` để ghi log, nhưng các endpoint này yêu cầu
JWT token (phải đăng nhập web). custom_api không thể đăng nhập web.

### Giải pháp

Thêm `INTERNAL_KEY` vào server.js:

- **Mặc định**: `"ace-step-internal-key-2024"`
- **Custom**: set biến môi trường `INTERNAL_KEY` (có thể đổi qua env)

Trong `start_v2.sh`, custom_api được chạy với:

```bash
ADMIN_BACKEND_URL="http://localhost:9012" \
ADMIN_TOKEN="ace-step-internal-key-2024" \
CUDA_VISIBLE_DEVICES=4 \
uv run python custom_api/custom_api_v2.py
```

Khi custom_api gọi `POST /api/jobs` với `Authorization: Bearer ace-step-internal-key-2024`,
auth middleware nhận ra đây là internal key → cho phép mà không cần JWT.

### Quy tắc

- **Admin (web)**: login → nhận JWT → gọi API
- **custom_api (nội bộ)**: gửi Internal Key → không cần JWT
- **Internal Key chỉ hoạt động** nếu gửi đúng Bearer token

---

## Cách chạy lại toàn bộ hệ thống

### Khởi động nhanh (dùng script)

```bash
# Dừng các service cũ
bash admin-manager/stop.sh

# Khởi động admin-manager (backend 9012 + frontend 9090)
bash admin-manager/start.sh

# Khởi động custom_api (port 9063, bao gồm cả log)
bash custom_api/start_v2.sh
```

### Khởi động từng phần

**1. Backend admin-manager (port 9012):**

```bash
cd admin-manager/backend
nohup node server.js > server.log 2>&1 &
```

**2. Frontend admin-manager (port 9090):**

```bash
cd admin-manager/frontend

# Lần đầu: build
npm run build

# Chạy
nohup npx next start -H 0.0.0.0 -p 9090 > server.log 2>&1 &
```

**3. custom_api (port 9063):**

```bash
cd /workspace/nhitny/ACE-Step-1.5
ADMIN_BACKEND_URL="http://localhost:9012" \
ADMIN_TOKEN="ace-step-internal-key-2024" \
CUDA_VISIBLE_DEVICES=4 \
nohup uv run python custom_api/custom_api_v2.py > custom_api/server.log 2>&1 &
```

### Dừng hệ thống

```bash
# Dùng script
bash admin-manager/stop.sh

# Hoặc kill tay
kill $(lsof -ti:9012) 2>/dev/null    # backend
kill $(lsof -ti:9090) 2>/dev/null    # frontend
kill $(lsof -ti:9063) 2>/dev/null    # custom_api

# Hoặc kill bằng process name
ps aux | grep "node server.js" | grep -v grep | awk '{print $2}' | xargs kill 2>/dev/null
ps aux | grep "next-server" | grep -v grep | awk '{print $2}' | xargs kill 2>/dev/null
ps aux | grep custom_api_v2 | grep -v grep | awk '{print $2}' | xargs kill 2>/dev/null
```

---

## Kiểm tra hoạt động

### Kiểm tra service đang chạy

```bash
ss -tlnp | grep -E "9012|9090|9063"
# Kết quả mong đợi:
# LISTEN ... *:9012 ... (node server.js)
# LISTEN ... *:9090 ... (next-server)
# LISTEN ... *:9063 ... (python3 custom_api_v2.py)
```

### Kiểm tra web

- **Admin dashboard**: http://192.168.1.252:9090
- **Login**: `admin` / `admin123`

### Kiểm tra ghi log

Gửi request test tới custom_api và kiểm tra log xuất hiện trên dashboard:

```bash
# Gửi request test
curl -s -X POST http://localhost:9063/sample \
  -H "Content-Type: application/json" \
  -d '{"query":"A happy pop song","user_id":"test"}' \
  | python3 -c "import sys,json; print(json.dumps(json.load(sys.stdin), indent=2))" 2>/dev/null || echo "API response received"

# Kiểm tra DB có log không
sqlite3 admin-manager/backend/admin.db \
  "SELECT id, user_id, endpoint, status, created_at FROM jobs ORDER BY id DESC LIMIT 5;"
```

### Kiểm tra internal key trực tiếp

```bash
# POST log (tạo job)
curl -s -X POST http://localhost:9012/api/jobs \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ace-step-internal-key-2024" \
  -d '{"user_id":"test","endpoint":"/one-shot","request_body":"{}","status":"PROCESSING"}'

# PUT log (cập nhật kết quả)
curl -s -X PUT http://localhost:9012/api/jobs/1 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ace-step-internal-key-2024" \
  -d '{"status":"SUCCESS","processing_time":5.2}'
```

---

## Xem log

| Service | File log |
|---------|----------|
| Backend admin-manager | `admin-manager/backend/server.log` |
| Frontend admin-manager | `admin-manager/frontend/server.log` |
| custom_api | `custom_api/server.log` |

```bash
# Xem log backend
tail -f admin-manager/backend/server.log

# Xem log custom_api
tail -f custom_api/server.log

# Xem log API riêng
tail -f custom_api/api.log
```

---

## Cấu trúc database

File: `admin-manager/backend/admin.db` (SQLite)

### Table `admins`

| Cột | Kiểu | Mô tả |
|-----|------|-------|
| id | INTEGER | PK |
| username | TEXT | Tên đăng nhập |
| password | TEXT | Mật khẩu (bcrypt hash) |

### Table `students`

| Cột | Kiểu | Mô tả |
|-----|------|-------|
| id | INTEGER | PK (trùng ID từ Summer API) |
| full_name | TEXT | Họ tên |
| birth_date | TEXT | Ngày sinh |
| class_name | TEXT | Lớp |
| school | TEXT | Trường |
| school_year | TEXT | Năm học |

### Table `jobs`

| Cột | Kiểu | Mô tả |
|-----|------|-------|
| id | INTEGER | PK (tự động tăng) |
| user_id | TEXT | ID học sinh gửi request |
| request_body | TEXT | Nội dung request (JSON string) |
| response_body | TEXT | Kết quả trả về (JSON string) |
| status | TEXT | `PROCESSING` / `SUCCESS` / `FAILED` |
| endpoint | TEXT | Endpoint được gọi |
| error_message | TEXT | Lỗi nếu có |
| processing_time | REAL | Thời gian xử lý (giây) |
| created_at | DATETIME | Thời điểm request đến |
| finished_at | DATETIME | Thời điểm xử lý xong |

---

## Các API endpoints

### Admin-manager backend (port 9012)

| Method | Endpoint | Auth | Mô tả |
|--------|----------|------|-------|
| `POST` | `/api/login` | — | Đăng nhập, trả về JWT token |
| `GET` | `/api/dashboard/logs` | JWT/Key | Danh sách log request |
| `GET` | `/api/dashboard/stats` | JWT/Key | Thống kê: tổng số, top users, top endpoints |
| `GET` | `/api/dashboard/users` | JWT/Key | Danh sách học sinh (từ Summer API) |
| `POST` | `/api/jobs` | JWT/Key | Tạo job mới (custom_api gọi) |
| `GET` | `/api/jobs` | JWT/Key | Danh sách jobs (phân trang, filter) |
| `GET` | `/api/jobs/:id` | JWT/Key | Chi tiết 1 job |
| `PUT` | `/api/jobs/:id` | JWT/Key | Cập nhật kết quả job (custom_api gọi) |
| `GET` | `/api/stats` | JWT/Key | Thống kê tổng quan |
| `GET` | `/api/students` | JWT/Key | Danh sách học sinh |
| `POST` | `/api/seed-students` | JWT/Key | Import danh sách học sinh |
| `POST` | `/api/seed` | — | Tạo tài khoản admin mặc định |
| `POST` | `/api/sync-students` | JWT/Key | Đồng bộ từ Summer API |

**Ghi chú**: `JWT/Key` nghĩa là chấp nhận cả JWT token (web login) và Internal Key (custom_api).

---

## Các file quan trọng

| File | Mô tả |
|------|-------|
| `admin-manager/backend/server.js` | Backend Express (399 dòng) |
| `admin-manager/backend/db.js` | Khởi tạo SQLite database |
| `admin-manager/frontend/pages/index.js` | Trang đăng nhập |
| `admin-manager/frontend/pages/dashboard.js` | Dashboard chính |
| `admin-manager/frontend/pages/jobs.js` | Danh sách jobs |
| `admin-manager/frontend/pages/job/[id].js` | Chi tiết job |
| `admin-manager/start.sh` | Script khởi động cả backend + frontend |
| `admin-manager/stop.sh` | Script dừng backend + frontend |
| `custom_api/custom_api_v2.py` | API server tạo nhạc (766 dòng) |
| `custom_api/start_v2.sh` | Script khởi động custom_api |

---

## Troubleshooting

| Vấn đề | Nguyên nhân | Cách fix |
|--------|-------------|----------|
| **"Cannot connect to backend"** khi login | Frontend gọi sai URL backend | Kiểm tra biến `API` trong `pages/index.js` |
| **Dashboard trống** | Chưa có request nào, hoặc custom_api thiếu `ADMIN_TOKEN` | Gửi thử request, kiểm tra `custom_api/server.log` |
| **Log không hiện dù đã gửi request** | `ADMIN_TOKEN` không được set hoặc sai | Kiểm tra trong `custom_api/server.log` có dòng `_create_job` không. Đảm bảo `ADMIN_TOKEN="ace-step-internal-key-2024"` |
| **Không sync được học sinh** | Summer API không reachable | `curl http://192.168.1.250:9040/api/admin/users` |
| **Frontend không chạy** | Cache lỗi hoặc chưa build | Xoá `.next`: `rm -rf admin-manager/frontend/.next` rồi chạy lại |
| **Port 9011 bị ghost** | Next.js router process treo | Dùng port 9090 thay thế, không dùng 9011 |
| **custom_api start xong tự tắt** | Process bị kill do timeout shell | Dùng `nohup` để chạy |
| **500 Internal Server Error** | Request body sai format | Kiểm tra JSON request, đúng field theo endpoint |


-----------------------------------------
### HƯỚNG DẪN CHẠY 

cd /workspace/nhitny/ACE-Step-1.5/admin-manager
./admin_manager.sh
Nhưng có 1 lưu ý quan trọng:
Script admin_manager.sh hiện tại vẫn đang:
đổi tên .next và out cũ
build lại
chạy frontend/backend
Tức là nó không cần bạn tự xóa .next nữa. Cứ để script lo.
Quy trình chuẩn từ giờ là:
cd /workspace/nhitny/ACE-Step-1.5/admin-manager
./admin_manager.sh
Sau đó kiểm tra:
curl -I http://127.0.0.1:9012/health
curl -I http://127.0.0.1:9090/summer/ai-agent-roleplay/admin/
Rồi mở:
https://ailab.siu.edu.vn/summer/ai-agent-roleplay/admin
Nếu script chạy xong mà frontend không lên, xem log:
tail -n 100 /workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/server.log