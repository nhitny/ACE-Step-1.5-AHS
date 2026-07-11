# Fix bug admin-manager frontend

## Khi nào dùng tài liệu này

Dùng khi web admin bị các lỗi như:
- mở được trang nhưng không login được
- báo `Cannot connect to backend`
- lỗi `404` với file `/_next/static/...`
- trang trắng, load mãi, hoặc JS/CSS không tải được

## Kiến trúc đang chạy hiện tại

Hiện tại frontend không chạy bằng `next start` nữa.
Frontend đang chạy theo cách:
1. `npm run build` để tạo bản build/export
2. phục vụ thư mục `out/` bằng file `serve_static.py`

Backend admin chạy riêng ở port `9012`.
Frontend phục vụ ở port `9090`.

## Đường dẫn quan trọng

- Frontend source: `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend`
- Backend source: `/workspace/nhitny/ACE-Step-1.5/admin-manager/backend`
- Log frontend: `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/server.log`
- Log backend: `/workspace/nhitny/ACE-Step-1.5/admin-manager/backend/server.log`

## Cách kiểm tra nhanh

### 1. Kiểm tra backend còn sống không

```bash
curl -i http://127.0.0.1:9012/health
```

Nếu đúng sẽ ra:

```json
{"status":"ok"}
```

### 2. Kiểm tra frontend còn chạy không

```bash
ss -ltnp | grep ':9090'
```

Nếu đang chạy đúng sẽ thấy process `python3` với `serve_static.py` giữ cổng `9090`.

### 3. Kiểm tra trang chủ frontend

```bash
curl -i http://127.0.0.1:9090/
```

### 4. Kiểm tra static asset

```bash
curl -i http://127.0.0.1:9090/_next/static/chunks/webpack-ee7e63bc15b31913.js
curl -i http://127.0.0.1:9090/_next/static/chunks/pages/index-3db04e4635e3944b.js
```

Nếu trả `200 OK` là asset đang phục vụ đúng.

## Cách khởi động lại chuẩn

### Bước 1. Dừng frontend cũ

```bash
pkill -f "serve_static.py" || true
pkill -f "next start -H 0.0.0.0 -p 9090" || true
```

### Bước 2. Build lại frontend

```bash
cd /workspace/nhitny/ACE-Step-1.5/admin-manager/frontend
npm run build
```

### Bước 3. Chạy frontend bằng static server

```bash
cd /workspace/nhitny/ACE-Step-1.5/admin-manager/frontend
python3 serve_static.py --host 0.0.0.0 --port 9090 --dir out
```

Nếu muốn chạy nền:

```bash
cd /workspace/nhitny/ACE-Step-1.5/admin-manager/frontend
setsid bash -lc "exec python3 serve_static.py --host 0.0.0.0 --port 9090 --dir out >> server.log 2>&1" </dev/null >/dev/null 2>&1 &
```

## Cách khởi động lại backend

```bash
cd /workspace/nhitny/ACE-Step-1.5/admin-manager/backend
bash stop_backend.sh
bash start_backend.sh
```

## Nếu login báo Cannot connect to backend

Kiểm tra file:

- `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/next.config.js`
- `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/pages/index.js`

Trạng thái đúng hiện tại:
- `next.config.js` không đóng cứng `NEXT_PUBLIC_API_URL`
- frontend sẽ tự gọi `http://<hostname>:9012`

Kiểm tra nhanh backend login:

```bash
curl -i -X POST http://127.0.0.1:9012/api/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin123"}'
```

## Nếu bị lỗi 404 _next/static

Đây thường là do:
- build cũ và build mới bị lệch
- từng chạy nhiều kiểu `next dev`, `next start`, `serve_static.py` chồng nhau
- trình duyệt giữ cache JS cũ

Cách xử lý:

### 1. Dừng hết process frontend

```bash
pkill -f "serve_static.py" || true
pkill -f "next start -H 0.0.0.0 -p 9090" || true
```

### 2. Tách build cũ ra nếu cần

```bash
cd /workspace/nhitny/ACE-Step-1.5/admin-manager/frontend
mv .next .next_stale_$(date +%Y%m%d_%H%M%S) 2>/dev/null || true
```

### 3. Build lại sạch

```bash
npm run build
```

### 4. Chạy lại static server

```bash
python3 serve_static.py --host 0.0.0.0 --port 9090 --dir out
```

### 5. Trên trình duyệt

Làm hard refresh:
- `Ctrl + Shift + R`
- hoặc mở tab ẩn danh

## Tài khoản mặc định

- Username: `admin`
- Password: `admin123`

## Ghi nhớ quan trọng

- Không nên chạy lẫn `next start` và `serve_static.py` cùng lúc trên port `9090`
- Nếu `9090` đã bị chiếm, kiểm tra bằng:

```bash
ss -ltnp | grep ':9090'
```

- Nếu cần kill đúng PID:

```bash
kill <PID>
```

## File liên quan

- `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/serve_static.py`
- `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/next.config.js`
- `/workspace/nhitny/ACE-Step-1.5/admin-manager/frontend/pages/index.js`
- `/workspace/nhitny/ACE-Step-1.5/admin-manager/backend/start_backend.sh`
- `/workspace/nhitny/ACE-Step-1.5/admin-manager/backend/stop_backend.sh`

## Cách xử lý ngắn gọn nhất

```bash
cd /workspace/nhitny/ACE-Step-1.5/admin-manager/frontend
pkill -f "serve_static.py" || true
pkill -f "next start -H 0.0.0.0 -p 9090" || true
mv .next .next_stale_$(date +%Y%m%d_%H%M%S) 2>/dev/null || true
npm run build
setsid bash -lc "exec python3 serve_static.py --host 0.0.0.0 --port 9090 --dir out >> server.log 2>&1" </dev/null >/dev/null 2>&1 &
```

Sau đó kiểm tra:

```bash
curl -i http://127.0.0.1:9090/
curl -i http://127.0.0.1:9012/health
```
