# 🎵 ACE-Step Custom API

API server tạo nhạc bằng AI — chạy trực tiếp, không hàng đợi, không Redis.

## 🚀 Chạy 1 câu lệnh

```bash
bash custom_api/start.sh
```

## Kiến trúc

```
┌─────────────┐     ┌────────────────────┐
│  Client     │────▶│  FastAPI + Model   │
│  (curl/web)  │     │  GPU 5 :9063      │
└─────────────┘     └────────┬───────────┘
                             │
                     ┌───────▼────────┐
                     │  outputs/       │
                     │  generated MP3  │
                     └────────────────┘
```

Không Redis, không worker, không Docker — API gọi model trực tiếp, trả kết quả đồng bộ.

## Các file trong thư mục

| File | Chức năng |
|------|-----------|
| `custom_api.py` | FastAPI server — load model, sinh nhạc, trả file |
| `start.sh` | Script chạy API (foreground, GPU 5, port 9063) |
| `README.md` | Tài liệu này |

## Cài đặt

```bash
uv sync
```

## Chạy thủ công

```bash
export CUDA_VISIBLE_DEVICES=5
uv run python custom_api/custom_api.py
```

## API Endpoints

Tất cả endpoint đều gọi model trực tiếp và chờ kết quả (không queue).

| Method | Endpoint | Mô tả |
|--------|----------|-------|
| `POST` | `/sample` | Tạo caption + lyrics từ mô tả |
| `POST` | `/format` | Cải thiện caption/lyrics |
| `POST` | `/generate` | Tạo nhạc từ caption + lyrics |
| `POST` | `/one-shot` | Sample + Generate 1 bước |
| `GET` | `/health` | Kiểm tra trạng thái server |

### POST `/one-shot`

Tạo lời bài hát rồi sinh nhạc ngay — endpoint chính.

**Request body:**

```json
{
  "query": "A sad love song about missing someone",
  "duration": 30,
  "batch_size": 1,
  "save_dir": "outputs/generated/"
}
```

**Response:**

```json
{
  "audios": [
    {
      "path": "/outputs/generated/20260625_120000_abc/output.mp3",
      "key": "uuid-abc",
      "sample_rate": 48000
    }
  ],
  "generated": {
    "caption": "...",
    "lyrics": "...",
    "bpm": 120,
    "key": "C major"
  }
}
```

### POST `/generate`

Tạo nhạc từ caption + lyrics có sẵn.

```bash
curl -s -X POST https://api.siu.edu.vn/ai-agent-generate-music/generate \
  -H "Content-Type: application/json" \
  -d '{"caption":"A happy pop song","lyrics":"La la la","duration":30}'
```

### POST `/sample`

Chỉ sinh caption + lyrics (không sinh nhạc).

### POST `/format`

Tinh chỉnh caption/lyrics có sẵn.

## Đường dẫn output

File MP3 được lưu tại `outputs/generated/` và truy cập qua web tại:
`https://api.siu.edu.vn/ai-agent-generate-music/outputs/generated/...`

## Metadata

Mỗi lần sinh nhạc, file `metadata.json` được lưu cùng với file MP3:

```json
{
  "timestamp": "2026-06-25T...",
  "input": { "caption": "...", "duration": 30 },
  "output": {
    "audios": [{ "path": "/outputs/...", "key": "...", "sample_rate": 48000 }],
    "generated": {
      "caption": "... do LLM tạo ra ...",
      "lyrics": "... lời bài hát ...",
      "bpm": 120,
      "key": "C major"
    }
  }
}
```

## Biến môi trường

| Biến | Mặc định | Mô tả |
|------|----------|-------|
| `API_HOST` | `0.0.0.0` | Host API server |
| `API_PORT` | `9063` | Port API server |
| `ACESTEP_CONFIG_PATH` | `acestep-v15-turbo` | Tên model DiT |
| `ACESTEP_LM_MODEL_PATH` | `acestep-5Hz-lm-0.6B` | Tên model LM |

## Xem log real-time

```bash
tail -f /tmp/acestep-api.log
```

## Lưu ý

- API map port `9063` → `https://api.siu.edu.vn/ai-agent-generate-music` (Kong proxy).
- Cần ~14GB VRAM để load cả DiT + LLM.
- Model checkpoints được tải từ thư mục `checkpoints/`.
- Outputs lưu ở `outputs/generated/`, bền vững qua các lần restart.

## Ví dụ curl nhanh

```bash
curl -s -X POST https://api.siu.edu.vn/ai-agent-generate-music/one-shot \
  -H "Content-Type: application/json" \
  -d '{"query":"A happy pop song, female vocals","duration":90}' \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print('Audio:', d['audios'][0]['path'] if d.get('audios') else 'none')"
```

curl -X POST https://api.siu.edu.vn/ai-agent-generate-music/one-shot \
  -H "Content-Type: application/json" \
  -d '{
    "query": "A happy pop song, female vocals",
    "duration": 90,
    "batch_size": 1,
    "vocal_language": "en"
  }'

  curl -X POST "https://api.siu.edu.vn/ai-agent-generate-music/one-shot" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "a happy pop song about summer",
    "user_id": "3",
    "duration": 15,
    "batch_size": 1,
    "audio_format": "mp3"
  }'


    curl -X POST "https://api.siu.edu.vn/ai-agent-generate-music/one-shot" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "a happy pop song about summer",
    "user_id": "5",
    "duration": 15,
    "batch_size": 1,
    "audio_format": "mp3"
  }'