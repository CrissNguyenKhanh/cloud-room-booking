# API contract — H02 Payment MOCK

**Phạm vi** Contract hiện có đối chiếu trên BE `e49f53a` và `c2a1e93`, với HTTP adapter FE `e2bcef0`. Cặp tích hợp là `PROPOSED`. Reconciliation và stale recovery bên dưới là hành vi mục tiêu đang chờ duyệt tại [decision register](gate-1-decisions.md).

## Request

| Method | Endpoint | Yêu cầu |
| --- | --- | --- |
| POST | `/api/v1/bookings/:id/payments` | JWT của chủ booking, `:id` UUID, `Idempotency-Key` 8–128 ký tự `[A-Za-z0-9._:-]`. JSON `{ "provider": "MOCK" }` hoặc body rỗng/`{}`. Schema strict. |
| GET | `/api/v1/bookings/:id/payment` | JWT của chủ booking, `:id` UUID. Đọc attempt mới nhất của booking. |

POST giữ nguyên body và headers theo contract hiện hành. Số tiền lấy từ `booking.total_price`, currency `VND`. Chế độ demo được cấu hình theo fixture tại Booking Service. `amount`, `currency`, `status` hoặc `scenario` trong POST đều là field ngoài schema.

## Response

| Trường hợp | HTTP | Kết quả |
| --- | --- | --- |
| POST tạo attempt | `201` | `{ "data": payment }`, kết quả nghiệp vụ theo `data.status`, gồm cả trường hợp `FAILED`. |
| POST replay đúng user/booking/key trong booking còn đủ điều kiện POST | `200` | `{ "data": payment }` với cùng ID, trạng thái hiện tại của attempt và header `Idempotency-Replayed: true`. |
| POST key mới khi đã có payment `PENDING` hoặc `SUCCEEDED` | `200` | `{ "data": payment }` của attempt hiện có, không gắn key mới vào DB và không trả header replay. |
| GET có attempt | `200` | `{ "data": payment }`. Chọn theo `created_at DESC, id DESC`. |
| GET chưa có attempt | `200` | `{ "data": null }`. Booking detail/list dùng `payment_status: "UNPAID"` khi chưa có attempt. |

`payment` có `id`, `booking_id`, `provider`, `amount`, `currency`, `status`, `provider_transaction_id`, `failure_reason`, `created_at`, `updated_at`, `paid_at`. `amount` là số nguyên VND dương. Cấu hình backend chuyển PostgreSQL `bigint` thành JSON number. FE cũng normalize chuỗi số và chuyển status sang chữ thường cho UI. Payment response không có `idempotency_key` hoặc `user_id`.

| `data.status` | Ý nghĩa | Trường kết quả |
| --- | --- | --- |
| `PENDING` | Attempt đang xử lý | `provider_transaction_id`, `failure_reason`, `paid_at` đều `null`. |
| `FAILED` | Backend đã ghi thất bại nghiệp vụ | Có `failure_reason`. `provider_transaction_id` và `paid_at` là `null`. |
| `SUCCEEDED` | Backend đã xác nhận thành công | Có `provider_transaction_id` và `paid_at`. `failure_reason` là `null`. |

## Lỗi, retry và tương thích

| HTTP | Mã | Điều kiện |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | UUID sai, key POST thiếu/sai, provider sai hoặc field body ngoài schema. |
| `401` | `AUTH_REQUIRED` / `INVALID_TOKEN` | JWT thiếu, không hợp lệ hoặc hết hạn. |
| `404` | `BOOKING_NOT_FOUND` | Booking không tồn tại hoặc không thuộc người gọi. Áp dụng cho GET và POST. |
| `409` | `BOOKING_NOT_PAYABLE` | POST với booking đã hủy hoặc tổng không dương. Kiểm tra này diễn ra trước replay. |
| `409` | `IDEMPOTENCY_KEY_REUSED` | User đã dùng key cho booking hợp lệ khác, sau khi kiểm tra booking đích. |
| `500` | `INTERNAL_ERROR` mặc định | Lỗi nội bộ chưa được phân loại. Nếu POST có thể đã ghi dữ liệu, kết quả cần đối chiếu. |

- Giữ error envelope `{ "error": { "code": "…", "message": "…" }, "request_id": "…" }` và `X-Request-Id` do middleware trả. Không thêm route nội bộ cho H02. FE đọc `data.status` và hiện trạng thái HTTP/mạng riêng.
- GET chỉ đọc latest theo booking và không xác định quan hệ với key. Nếu GET trả `FAILED` khi có intent chưa rõ, UI giữ key và chỉ dùng kết quả này làm trạng thái đã quan sát của booking. GET lỗi khóa replay. GET hợp lệ và chưa xác nhận `SUCCEEDED` cho phép khách chủ động replay cùng key. Xem FR-005, AC-08, AC-15 và AC-16.
- `201 FAILED` xác định attempt vừa tạo cho key trong request. `200 FAILED` chỉ là replay của đúng key, vì nhánh trả attempt active cho key khác chỉ trả `PENDING`/`SUCCEEDED` và không ghi key mới. UI dựa vào `data.status` của response POST, không phụ thuộc đọc header replay qua CORS. `SUCCEEDED` từ GET hoặc POST kết thúc thao tác thanh toán. Customer/admin cancel sau `SUCCEEDED` trả `409 PAID_BOOKING_CANNOT_CANCEL`.

### Stale recovery đề xuất

| Request | Điều kiện | Kết quả tương thích |
| --- | --- | --- |
| GET latest | Attempt vẫn `PENDING`, kể cả quá deadline | `200 { data: payment }` với trạng thái đang lưu. GET không ghi DB. |
| POST cùng key | Attempt `PENDING` trước deadline | `200 PENDING`, cùng ID, có header replay. |
| POST cùng key | Attempt MOCK còn `PENDING` tại hoặc sau deadline, booking hợp lệ | Transition nguyên tử sang `FAILED`. Trả `200`, cùng ID, có header replay và `failure_reason`. Các replay sau đó trả cùng kết quả. |
| POST key khác khi attempt trước vẫn active | `PENDING` hoặc `SUCCEEDED` | `200` với attempt active, không gắn key mới, không recovery theo key khác. |
| POST key mới sau khi thất bại đã xác nhận, booking vẫn payable | Không còn attempt active | Tạo attempt mới với `201`. |

Deadline và kiểm tra quyền do backend quyết định. Recovery không bổ sung HTTP code, field, route, header hoặc trạng thái public. Xem [D-04](gate-1-decisions.md#d-04--stale-pending-recovery).

Nguồn mã tại [`booking-controller.js`](../../services/booking-service/src/controllers/booking-controller.js#L138), [`payment-service.js`](../../services/booking-service/src/services/payment-service.js#L48), [`booking-repository.js`](../../services/booking-service/src/repositories/booking-repository.js#L129) và [migration 003](../../services/booking-service/db/migrations/003_payments.sql#L1).
