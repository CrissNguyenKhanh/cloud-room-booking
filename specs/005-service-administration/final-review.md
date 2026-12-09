# Local Final Review · 005 Service Administration

**Local verification** PASS · **Runtime acceptance** BLOCKED_ENVIRONMENT · **Release readiness** NOT READY.

Checkpoint 004: BE `f54a227e610acb9c0eb0af836b8340fd1c1abd23`, FE `07cff98a5db91f25b9c5c4dd70eeb32ff0ffc827`. Normal push `feat/commerce-service-order-management`, fetch SHA và tree đều khớp. Giữ nguyên source đã kiểm chứng sau chuẩn hóa CRLF/LF và tái sử dụng bằng chứng 147 BE, 186 FE, build và smoke.

| Kiểm tra 005 | Kết quả |
| --- | --- |
| BE syntax và full suite | 154 PASS gồm Identity 9, Booking 95 và Notification 50. 5 PostgreSQL opt-in harness skip. |
| FE Vitest | 193/193 PASS, 38 tệp. |
| Production build | PASS với cấu hình real-mode loopback. Route 005 tải riêng một chunk. |
| Edge Headless | PASS qua HTTP giả lập loopback, Manager login, KPI, zero price, edit, confirm và refresh, 360/1280 px. |
| Regression H02/H12/003/004 | PASS trong hai full suite. Runtime các milestone trước vẫn chờ lab. |

## Findings và xử lý

- HIGH · quyền quản trị giá không đi cùng toàn bộ quyền xử lý đơn. Route Commerce dùng MANAGER/ADMIN; HTTP kiểm đủ role và lễ tân còn truy cập order management. Canonical JWT và envelope dùng baseline.
- HIGH · không tin client cung cấp revision, actor, giá đơn hay metadata. PATCH có CAS trên đúng catalog row, giá 0 bị kiểm riêng với giá trống, actor lấy từ JWT. Không ghi booking/payment/history. Test fake chứng minh snapshot và kết quả HTTP, PostgreSQL locking còn TC-10/11.
- MEDIUM · H12 policy ảnh được dùng chung cho write, staff response và public response. Thêm kiểm control character, query/hash rỗng, credential/host. Adapter FE và preview chỉ chấp nhận tài nguyên HTTPS thuộc host được duyệt. Không thêm upload.
- MEDIUM · UI tránh gửi lại mutation sau lỗi mơ hồ và yêu cầu reload. Build ban đầu có cảnh báo kích thước điều hướng bundle, xử lý bằng tải riêng route quản trị. Lỗi smoke ban đầu từ fixture CORS thiếu PATCH, thêm header và chạy lại qua.
- 006–009 vẫn tạm. Không bật CI service container hay kết nối Neon. Chưa có kết quả clean/upgrade trên PostgreSQL thật.

**Traceability** 8 FR, 9 AC, 10 tasks, 12 cases. TC-01…TC-08 đã có bằng chứng local. TC-09…TC-12 `BLOCKED_ENVIRONMENT`, backlog tích lũy 44. [Tasks](tasks.md) · [Test matrix](test-matrix.md) · [Runtime backlog](runtime-backlog.md).
