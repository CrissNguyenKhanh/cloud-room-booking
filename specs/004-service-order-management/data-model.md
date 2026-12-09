# Data Model · 004

- **ServiceOrder** mở rộng `status` và thêm `version` (0 khi PLACED, tăng một cho mỗi transition), `status_changed_at` (nullable cho đơn mới và cũ ở 007). Snapshot và owner giữ nguyên.
- **ServiceOrderTransition**: `order_id` FK cùng schema, `from_status`, `to_status`, `from_version`, `actor_user_id` UUID không cross-FK, `reason` nullable (bắt buộc 3–300 khi CANCELLED), `changed_at` bằng clock update, `idempotency_key` unique theo order và `from_version` unique theo order.
- Lifecycle: PLACED → CONFIRMED → IN_PROGRESS → COMPLETED, PLACED/CONFIRMED → CANCELLED. Hai terminal không có transition mới.
- Giữ booking lock trước order lock. Sau lock kiểm replay, version, state và eligibility. CONDITIONAL UPDATE và INSERT audit trong writable CTE, fail thì rollback. Lấy event cũ trả khi tuple actor/version/to/reason khớp.
- 008 là TEMPORARY_MIGRATION_VERSION sau 006/007, không sửa migration lịch sử.
