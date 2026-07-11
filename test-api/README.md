### chạy kiểm tra xem khi gửi 100 request thì có hiển thị trên dashboard admin không á
Xong rồi. Code mới:
- Chỉ dùng /one-shot, duration = 90s
- Phase 1: queue 100 task cùng lúc (trả về ngay)
- Phase 2: poll /task/{task_id} đến khi xong hết
- Phase 3: kiểm tra dashboard
Chạy bằng lệnh:
uv run python test-api/dashboard_log_test.py
Lưu ý: 100 task 90s sẽ chạy lâu (có thể 15-30 phút tuỳ queue worker), nên để chạy ngầm thì dùng:
nohup uv run python test-api/dashboard_log_test.py > test-api/test_result.log 2>&1 &
tail -f test-api/test_result.log