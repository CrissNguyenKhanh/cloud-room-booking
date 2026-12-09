# Local Final Review · 004 Service Order Management

**Local verification** PASS · **Runtime acceptance** BLOCKED_ENVIRONMENT · **Release readiness** NOT READY.

Checkpoint 003 `feat/commerce-service-ordering` push và fetch SHA/tree trùng. BE `9a2764d0b3792516c136df0f96da92718954ab97`, FE `ed869f378ea5b781e4850e91634b3b2b1efdf05d`. Nội dung source khớp cây 003 đã kiểm sau chuẩn hóa line endings; không đổi dependency/runtime config. 004 dùng hai worktree riêng từ hai SHA này.

| Kiểm tra 004 | Kết quả |
| --- | --- |
| BE syntax và npm test | 147 PASS (9 Identity, 88 Booking, 50 Notification), 4 PostgreSQL harness skip. |
| FE Vitest | 186/186 PASS, 36 tệp. |
| FE production build | PASS; real API config dùng loopback cho phép kiểm cục bộ. |
| Edge Headless | HTTP giả lập loopback. Login staff, list, detail, dialog, retry cùng intent sau phản hồi lỗi và audit refresh. 360/1280 px không overflow ngang toàn trang. |
| Regression | Full BE/FE bao gồm H02, H12 và 003. POST 003 replay PLACED giữ snapshot; GET own hiển thị trạng thái hiện hành. |

## Findings đã xử lý và giới hạn

- HIGH: cập nhật đồng thời và retry không được ghi hai lần. Booking lock trước order lock, check audit/replay trước version, update có predicate và ghi audit bằng writable CTE dùng cùng timestamp. Fake HTTP kiểm winner/mismatch; PostgreSQL thật còn TC-13–TC-15.
- HIGH: staff và own dùng policy riêng đúng Platform; owner duy trì cho own-list/receipt cả ADMIN. Staff projection chỉ lấy booking code, dates/status và UUID khách, không truy vấn Identity hay xuất key. HTTP test xác nhận role boundaries và request ID.
- MEDIUM: FE 003 từng chỉ chấp nhận PLACED. FE 004 mở rộng enum cho receipt, giữ các kiểm tra snapshot tiền/body và hiển thị trạng thái hiện tại. Dialog giữ key/version khi lỗi mơ hồ, tải lại khi stale.
- 006–008 là TEMPORARY_MIGRATION_VERSION. Chưa áp dụng migration. Event SERVICE_ORDER_UPDATED còn phụ thuộc Booking CHECK và Notification validator; không mở rộng ở đây.
- 7 FR / 9 AC / 13 tasks / 16 case. TC-13–TC-16 còn chờ runtime; backlog tích lũy 40 ID riêng. Giữ scope ngoài 005.

[Spec](spec.md) · [Tasks](tasks.md) · [Test matrix](test-matrix.md) · [Runtime backlog](runtime-backlog.md)
