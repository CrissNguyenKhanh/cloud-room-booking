# Local Final Review · 003 Service Ordering

**Date** 2026-12-06 · **Local verification** PASS · **Runtime** `BLOCKED_ENVIRONMENT` · **Release readiness** NOT READY.

## Bằng chứng

| Kiểm tra | Kết quả |
| --- | --- |
| BE `npm run check`, `node --check` các module/test mới | PASS |
| BE `npm test` | 140 PASS, gồm Identity 9, Booking 81 và Notification 50. Ba harness opt-in PostgreSQL bị bỏ qua riêng. |
| FE Vitest `--maxWorkers=4` | 179/179 PASS, 34 tệp. |
| FE production build | PASS với real mode và ba loopback origin trong môi trường kiểm. |
| Edge Headless UI smoke | HTTP giả lập tại loopback. Qua catalog, login, chọn booking, xác nhận, phản hồi lỗi giả lập HTTP 500, retry đúng key/body, thông báo giá thay đổi, reload xác nhận và không tràn ngang 360/1280 px. |
| H02/H12 regression | Các suite sẵn có chạy trong full BE/FE; H02 recovery/H12 PG opt-in vẫn bị bỏ qua. Checkpoint Phase 1 không thay đổi. |

## Review findings và remediation

- **HIGH, đã xử lý** Đọc key trước eligibility và đọc lại sau booking lock. Khi unique conflict chờ transaction khác, dùng SELECT riêng ở READ COMMITTED để thấy winner. Test HTTP fake kiểm thứ tự/fallback. Chứng minh chờ PostgreSQL thật còn ở TC-17.
- **HIGH, đã xử lý** Giá/tên authoritative trong conditional INSERT đọc cùng schema với hai row lock, không tin giá client. JWT subject hợp lệ và role được kiểm ở Commerce. Cả STAFF ngoài quyền và ADMIN không sở hữu bị từ chối theo contract. Không thay RBAC chung.
- **MEDIUM, đã xử lý** FE không kéo retry qua danh mục/booking hiện tại. Giữ intent qua lỗi mơ hồ, reload và lỗi permission trước khi có thể kiểm kết quả cũ. Bỏ response sau khi đổi user/route, kiểm DTO và tuple trước khi xóa intent. API receipt gửi Cache-Control no-store.
- **MEDIUM, quyết định tạm** `007_service_orders.sql` là `TEMPORARY_MIGRATION_VERSION`. 006 H12 cũng tạm. Không đổi migration cũ. Cần phối hợp version, ledger, nội dung nghiệp vụ trước khi tích hợp chung.
- **Giới hạn đã biết** Handoff Platform nêu stateless JWT cho phần lớn Booking routes. Chưa có nghiệm thu chung hoặc browser E2E real mode qua PostgreSQL. Đây không phải release acceptance.

## FR / AC / task / test

10 FR, 12 AC, 17 tasks, 19 test cases. TC-01–TC-15 có bằng chứng HTTP/test fake, Vitest, full regression hoặc smoke. TC-16–TC-19 vẫn chờ lab. H02 và H12 vẫn giữ trạng thái runtime Phase 1. Không có commit, push, merge, migration lên DB hoặc deploy.

[Tasks](tasks.md) · [Test matrix](test-matrix.md) · [Runtime quickstart](quickstart.md)
