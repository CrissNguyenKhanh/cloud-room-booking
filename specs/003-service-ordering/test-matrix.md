# Test Matrix · 003 Service Ordering

| Case | FR | AC | Lớp | Kiểm tra |
| --- | --- | --- | --- | --- |
| TC-01 | FR-001, FR-005 | AC-01 | HTTP | Owner tạo 201 với snapshot đúng. |
| TC-02 | FR-003 | AC-11 | HTTP | JWT thiếu/hết hạn/invalid sub, CUSTOMER/USER/ADMIN và staff ngoài quyền. |
| TC-03 | FR-003 | AC-02 | HTTP | Booking missing/non-owner cùng 404. |
| TC-04 | FR-001, FR-004 | AC-02 | HTTP | Cancelled/checkout cutoff từ chối. |
| TC-05 | FR-001, FR-004 | AC-03 | HTTP/FE | Dịch vụ thiếu trả 404. Mục UNAVAILABLE không có CTA đặt và API từ chối khi availability đổi. |
| TC-06 | FR-002, FR-004 | AC-04 | HTTP | Qty sai kiểu/miền, body thêm giá hoặc owner. |
| TC-07 | FR-004, FR-005 | AC-05 | HTTP/FE | Zero/max integer, snapshot mới, FE thông báo đổi giá. |
| TC-08 | FR-006 | AC-07, AC-08 | HTTP | Replay cùng key trả 200 và header, mismatch 409 và fake đường conflict read-back. |
| TC-09 | FR-003, FR-005, FR-008 | AC-10 | HTTP/FE | Own receipt reload bất biến, missing/non-owner 404. |
| TC-10 | FR-001, FR-002, FR-009 | AC-06 | FE | Paginated selectable bookings, no eligible, confirmation và states. |
| TC-11 | FR-002, FR-007 | AC-07 | FE | Chặn double-click, lưu exact intent trước POST. |
| TC-12 | FR-007 | AC-08, AC-09 | FE | Timeout/network/5xx/invalid response giữ đúng key/body qua reload và không đổi scope. |
| TC-13 | FR-003, FR-007, FR-009 | AC-09, AC-11 | FE | 401 giữ intent và route tái đăng nhập, stale response bỏ qua. |
| TC-14 | FR-004, FR-008 | AC-05, AC-09, AC-10 | FE | Strict POST DTO, từ chối response sai tuple/shape, đọc receipt. |
| TC-15 | FR-010 | AC-12 | BE/FE | Regression H02/H12, cú pháp và production build. |
| TC-16 | FR-005, FR-010 | AC-01, AC-04, AC-05, AC-12 | PostgreSQL | Migration clean/upgrade, rerun, FK/constraints và bảo toàn booking/payment. |
| TC-17 | FR-006 | AC-07, AC-08, AC-09 | PostgreSQL | Xung đột commit giữa clients độc lập, same/different tuple. |
| TC-18 | FR-001, FR-003–FR-005 | AC-02, AC-03, AC-05, AC-10 | PostgreSQL | Service price/status/cancel race, clock DB và snapshot giữ nguyên. |
| TC-19 | FR-001–FR-003, FR-007–FR-010 | AC-01–AC-03, AC-05–AC-07, AC-09–AC-12 | Browser real, HTTP/PG | Từ CTA AVAILABLE đến form bảo vệ phiên. Guest/staff ngoài quyền và booking khác owner hoặc đã hủy bị từ chối trước ghi. Xác nhận đơn hợp lệ, retry, reload và đọc own receipt trên mobile/desktop. H12/TC-19 kiểm guest và catalog read-only. |

TC-16–TC-19 giữ `BLOCKED_ENVIRONMENT` khi thiếu lab PostgreSQL được cấp quyền. UI/HTTP giả lập có thể cung cấp bằng chứng riêng, không thay PostgreSQL và browser real mode.


**Cục bộ** TC-01–TC-15 có bằng chứng unit/HTTP fake, Vitest, full suite và UI Edge giả lập. Chi tiết thực thi ở [final review](final-review.md).
