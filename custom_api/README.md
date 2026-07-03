# ACE-Step Custom API

API server tạo nhạc bằng AI (ACE-Step), chạy trên GPU với hàng đợi SQLite và web admin quản lý jobs.

## Yêu cầu

- GPU NVIDIA với ~14GB VRAM (DiT + LLM)
- Python 3.11+ (uv)

## Cài đặt

```bash
uv sync
```

## Chạy API server

```bash
bash custom_api/start.sh
```

Server chạy trên port 9063 (GPU 6). Log ghi vào `custom_api/api.log`.

## Kiến trúc

```
                     ┌──────────────────────────────────┐
                     │  Web Admin (quản lý jobs)         │
                     │  localhost:4000 (backend)         │
                     │  localhost:3001 (frontend)        │
                     └──────────┬───────────────────────┘
                                │ POST /api/jobs (tạo job)
                                │ PUT  /api/jobs/:id (cập nhật)
                                v
┌─────────────┐     ┌──────────────────────────────────────┐
│  Client     │────▶│  FastAPI :9063                        │
│  (curl/app)  │     │                                      │
└─────────────┘     │  POST /one-shot → SQLite queue        │
                    │  Worker thread → xử lý từng task       │
                    │  POST /sample, /generate (trực tiếp)   │
                    └──────────┬───────────────────────────┘
                               │
                        ┌──────▼──────┐
                        │  outputs/    │
                        │  *.mp3       │
                        └─────────────┘
```

## Hàng đợi SQLite (Queue)

### Vấn đề

ACE-Step là single-GPU system — mỗi lần chỉ sinh được 1 bài nhạc. Khi 100 request đến cùng lúc, nếu không có queue:

- Tất cả request cùng gọi model → CUDA OOM / lỗi
- Server quá tải, nginx trả 504 Gateway Timeout

### Giải pháp: SQLite queue

- `/one-shot` là endpoint chính (tạo caption + sinh nhạc)
- Mỗi request `/one-shot` được insert vào bảng `tasks` trong SQLite với status `pending`
- Worker thread chạy nền, lấy từng task một, xử lý xong mới lấy task tiếp theo
- Request thread poll queue mỗi 1 giây, chờ task hoàn thành rồi trả response

File SQLite: `custom_api/task_queue.db` (tự động xóa khi restart bằng `start.sh`)

Các endpoint `/sample`, `/generate`, `/format` vẫn chạy đồng bộ (gọi model trực tiếp) vì ít dùng.

### Queue flow

```
1. Client POST /one-shot
2. Server tạo task_id (UUID) → insert SQLite (status=pending)
3. Request thread bắt đầu poll queue (sleep 1s giữa các lần)
4. Worker thread: lấy task → update status=processing → sinh nhạc
5. Worker thread: update status=done + lưu kết quả
6. Request thread: thấy status=done → trả response cho client
```

## Web Admin (Quản lý jobs)

### Chạy backend (Node.js)

```bash
cd admin-manager/backend
npm start
# Chạy ở port 4000
```

### Chạy frontend (Next.js)

```bash
cd admin-manager/frontend
npm run dev
# Chạy ở port 3001
```

### Cách hoạt động

- API server tự động POST `/api/jobs` lên admin backend khi có request tới
- Khi xử lý xong, gửi PUT `/api/jobs/:id` để cập nhật kết quả
- Web admin dashboard hiển thị danh sách jobs, trạng thái, thời gian xử lý
- Xem tại `http://localhost:3001/dashboard`

### Token

Web admin yêu cầu token để xác thực:

```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwidXNlcm5hbWUiOiJhZG1pbiIsImlhdCI6MTc4MjgxMDQzMSwiZXhwIjoxODE0MzQ2NDMxfQ.Oj-v1EMvMvcx58c8SWeZ3jjUFAy8TiR21MNk_J-9NRE
```

## API Endpoints

| Method | Endpoint | Queue | Mô tả |
|--------|----------|-------|-------|
| `GET` | `/health` | — | Kiểm tra trạng thái server |
| `POST` | `/sample` | Trực tiếp | Tạo caption + lyrics từ mô tả |
| `POST` | `/format` | Trực tiếp | Cải thiện caption/lyrics có sẵn |
| `POST` | `/generate` | Trực tiếp | Tạo nhạc từ caption + lyrics |
| `POST` | `/one-shot` | **Queue** | Xếp hàng đợi, trả về `task_id` ngay |
| `GET` | `/task/{task_id}` | — | Poll kết quả của task đã queue |

### POST `/one-shot`

Tạo lời bài hát (LLM) rồi sinh nhạc (DiT) — endpoint chính. Request được xếp hàng đợi và **trả về ngay** `task_id`. Client dùng `GET /task/{task_id}` để poll kết quả.

**Request:**

```json
{
  "query": "a happy pop song about summer",
  "duration": 30,
  "batch_size": 1,
  "vocal_language": "en",
  "instrumental": false,
  "user_id": "5"
}
```

**Response (ngay lập tức, ~50ms):**

```json
{
  "task_id": "9e4e0f86-119e-43a6-bce9-fb9b981149b5",
  "status": "queued"
}
```

### GET `/task/{task_id}`

Poll kết quả của một task đã queue. Gọi mỗi 1-2 giây cho đến khi `status` là `done` hoặc `failed`.

**Response (đang xử lý):**

```json
{
  "task_id": "9e4e0f86-119e-43a6-bce9-fb9b981149b5",
  "status": "processing"
}
```

**Response (hoàn thành):**

```json
{
  "task_id": "9e4e0f86-119e-43a6-bce9-fb9b981149b5",
  "status": "done",
  "result": {
    "success": true,
    "caption": "...",
    "lyrics": "...",
    "bpm": 120,
    "audios": [
      {
        "path": "/outputs/generated/20260702_120000/uuid.mp3",
        "key": "uuid-abc",
        "sample_rate": 48000
      }
    ]
  }
}
```

**Response (thất bại):**

```json
{
  "task_id": "9e4e0f86-119e-43a6-bce9-fb9b981149b5",
  "status": "failed",
  "result": {
    "success": false,
    "error": "Failed to generate caption from query"
  }
}
```

### POST `/generate`

Tạo nhạc từ caption + lyrics có sẵn (không queue).

### POST `/sample`

Chỉ sinh caption + lyrics từ mô tả (không sinh nhạc).

### POST `/format`

Tinh chỉnh caption/lyrics có sẵn.

## Đường dẫn output

File MP3 được lưu tại `outputs/generated/` và truy cập qua:
`https://api.siu.edu.vn/ai-agent-generate-music/outputs/generated/...`

Metadata JSON đi kèm mỗi file.

## Biến môi trường

| Biến | Mặc định | Mô tả |
|------|----------|-------|
| `API_HOST` | `0.0.0.0` | Host API server |
| `API_PORT` | `9063` | Port API server |
| `ADMIN_BACKEND_URL` | `http://localhost:4000` | URL web admin backend |
| `ADMIN_TOKEN` | — | Token xác thực admin |
| `ACESTEP_CONFIG_PATH` | `acestep-v15-turbo` | Tên model DiT |
| `ACESTEP_LM_MODEL_PATH` | `acestep-5Hz-lm-0.6B` | Tên model LM |
| `CORS_ORIGINS` | `*` | CORS allowed origins |
| `ACESTEP_SKIP_MODELS` | — | Bật để chạy queue-only (không load model) |

## Production

Server thật chạy tại:

- **API**: `https://api.siu.edu.vn/ai-agent-generate-music/` → nginx → localhost:9063
- **Admin backend**: port 4000
- **Admin frontend**: port 3001

## Ví dụ queue + poll

```bash
# 1. Queue
TASK_ID=$(curl -s -X POST https://api.siu.edu.vn/ai-agent-generate-music/one-shot \
  -H "Content-Type: application/json" \
  -d '{"query":"A happy pop song","duration":30,"user_id":"1"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['task_id'])")
echo "Task: $TASK_ID"

# 2. Poll until done
while true; do
  resp=$(curl -s "https://api.siu.edu.vn/ai-agent-generate-music/task/$TASK_ID")
  status=$(echo "$resp" | python3 -c "import sys,json; print(json.load(sys.stdin).get('status',''))")
  [ "$status" = "done" ] && echo "✅ $resp" && break
  [ "$status" = "failed" ] && echo "❌ $resp" && break
  sleep 2
done
```

## Lưu ý

- `/one-shot` không block — trả về `task_id` ngay trong ~50ms, không lo nginx timeout
- Mỗi request tốn ~25-30 giây xử lý (LLM + DiT), chạy tuần tự qua queue
- Queue xử lý tuần tự — 10 request mất ~5 phút
- Poll `/task/{task_id}` mỗi 1-2 giây để nhận kết quả
- Cần ~14GB VRAM để load cả DiT + LLM
- Model checkpoints ở thư mục `checkpoints/`
