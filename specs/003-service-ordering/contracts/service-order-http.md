# HTTP Contract · Service Ordering

| Method/path | Auth và kết quả |
| --- | --- |
| POST `/api/v1/services/orders` | JWT, `services.order_own`, `Idempotency-Key` 8–128 ký tự `[A-Za-z0-9._:-]`. Body strict `{booking_id: UUID, service_id: UUID, quantity: integer 1..10}`. Lần đầu 201; replay 200 và `Idempotency-Replayed: true`. |
| GET `/api/v1/services/orders/:id` | JWT, cùng permission và owner. 200 với xác nhận đã lưu. |

Cả hai trả `{data: {id, booking_id, service_id, service_name, quantity, unit_price, total_amount, currency, status, created_at}}`. Giá và tổng là số nguyên JSON, `currency = VND`, `status = PLACED`. Không trả user_id, key, giá phòng, payment hay thông tin nội bộ. X-Request-Id và shared error envelope giữ nguyên.

- 400 `VALIDATION_ERROR` với UUID/key/body không hợp lệ hoặc field ngoài contract.
- 401 `AUTH_REQUIRED` hoặc `INVALID_TOKEN`. 403 `FORBIDDEN` hoặc `ACCOUNT_LOCKED`.
- 404 `BOOKING_NOT_FOUND` cho missing/non-owner, `SERVICE_NOT_FOUND` cho dịch vụ thiếu, `SERVICE_ORDER_NOT_FOUND` cho đơn missing/non-owner.
- 409 `BOOKING_NOT_ELIGIBLE`, `SERVICE_UNAVAILABLE`, `IDEMPOTENCY_KEY_REUSED` cho key trùng nhưng tuple khác.
- 500 `INTERNAL_ERROR` cho lỗi bất ngờ. FE coi timeout/network/5xx/response hỏng là chưa chắc chắn và retry đúng key/payload.

Replay được tra trước khi kiểm lại điều kiện có thể đổi. Khác key là ý định khác. Quyền ADMIN không bỏ owner check. Không mở GET list, PATCH, DELETE hoặc action quản lý.
