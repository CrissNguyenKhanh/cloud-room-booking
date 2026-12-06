# Data model — H02 Payment MOCK

**Trạng thái** `DRAFT` · **Kết luận schema** Dùng PostgreSQL hiện có. Thiết kế hiện tại không cần migration mới.

## Thực thể và trường có ràng buộc

Các tên `Booking`, `Payment`, `DemoScenario` và `PaymentIntent` dùng cho traceability. Hai thực thể đầu lưu trong schema Booking. Hai thực thể còn lại là cấu hình phía server và dữ liệu client.

| Trường | Ràng buộc và ownership |
| --- | --- |
| `Booking.id`, `Booking.user_id` | UUID của booking và chủ booking. Backend lấy chủ thể từ JWT và kiểm tra ownership trước POST/replay/GET. |
| `Booking.status` | Giữ trạng thái booking hiện hành. `CANCELLED` chặn POST. Lock row này trước payment và dùng lại lock của cancel. |
| `Booking.total_price` | `bigint` VND authoritative, được phép bằng 0 ở booking. Chỉ mức dương đủ điều kiện payment. |
| `Payment.id`, `Payment.booking_id`, `Payment.user_id` | UUID payment và phạm vi booking/user, FK `booking_id` trong cùng schema. Replay giữ cùng payment ID. |
| `Payment.idempotency_key` | Text, input đã validate 8–128 ký tự theo contract. Unique theo `(user_id, idempotency_key)`. Key dùng ở booking khác trong cùng user bị từ chối. |
| `Payment.provider`, `Payment.currency`, `Payment.amount` | `MOCK`, `VND`, amount dương từ `Booking.total_price`, kiểu `bigint` theo DB. Client không cung cấp các giá trị ghi tiền. |
| `Payment.status` | `PENDING`, `FAILED`, `SUCCEEDED`. Một booking có tối đa một row nằm trong tập `PENDING`/`SUCCEEDED` nhờ partial unique index 003. Terminal bất biến. |
| `Payment.created_at` | `timestamptz`. Với attempt mới, dùng clock DB lúc INSERT sau khi lấy booking lock. Deadline cố định bằng `created_at + 30 giây`. |
| `Payment.updated_at`, `Payment.paid_at`, `Payment.provider_transaction_id`, `Payment.failure_reason` | Update timestamp khi ghi kết quả. `PENDING` có ba trường kết quả null. `SUCCEEDED` có `paid_at` và transaction ID, failure reason null. `FAILED` có failure reason, hai trường còn lại null. Giữ constraint 003. |
| `DemoScenario.booking_id`, `DemoScenario.mode` | UUID fixture trong allowlist cấu hình server của lab, mode `SUCCESS`, `FAILURE`, `FAIL_ONCE`. Ngoài map mặc định `SUCCESS`. Tra lịch sử đã commit dưới booking lock, không lưu counter mới. |
| `PaymentIntent.backend`, `PaymentIntent.user_id`, `PaymentIntent.booking_id` | Namespace `sessionStorage` của backend/mode, user đã auth và UUID booking trong cùng tab. Không lưu credential hoặc payment data nhạy cảm. |
| `PaymentIntent.key` | Lưu trước POST. Giữ khi kết quả chưa xác nhận, không TTL. Sau POST `FAILED` xác nhận đúng intent hoặc booking terminal theo D-03 mới dọn intent. Nếu mất storage trong `PENDING`, UI chỉ đọc state backend trong lúc lab operator xác minh. |

## Chuyển trạng thái và transaction

| Thao tác | Khóa và predicate | Ghi dữ liệu |
| --- | --- | --- |
| Prepare | Khóa booking → row payment nếu tồn tại. Kiểm tra quyền, payable, cùng key và active payment trước insert. | Insert `PENDING`, key gắn đúng booking và user. Commit trước provider. |
| Finalize success | Booking → payment, đúng payment ID, `PENDING`/`MOCK`, booking chưa hủy, clock DB lúc UPDATE trước deadline. Kết quả provider còn trong timeout. | `SUCCEEDED`, transaction ID, `paid_at`, `updated_at`. |
| Finalize failure | Booking → payment, đúng payment ID còn `PENDING`. Provider fail/timeout, hủy hoặc hết deadline. | `FAILED` cùng reason. Completion sau terminal chỉ đọc kết quả. |
| Recovery | Booking → payment, đúng ID, `PENDING`, `MOCK`, clock DB lúc UPDATE bằng hoặc sau deadline. Cùng-key owner replay hoặc lab operator có quyền. | `FAILED` trên hàng cũ. Same-key replay không insert, GET không ghi bảng. |
| Retry sau thất bại | Transaction prepare chạy lại khi khách chủ động gửi key mới sau xác nhận `FAILED`. | Hàng `FAILED` cũ bảo toàn, hàng mới `PENDING` nếu booking còn hợp lệ. |

## Tương thích dữ liệu

Migration 003 đã có unique key, FK nội bộ, partial index theo booking và constraints các trường kết quả. Policy cố định ở Booking Service dùng cột thời gian hiện tại, không thêm counter, lease, trạng thái hay bảng intent. Lab upgrade kiểm chứng 004–005 với dữ liệu room/booking/payment trước khi triển khai code. Nếu nhóm cần deadline riêng từng attempt hoặc provider có side effect, mở lại thiết kế và đánh giá migration SQL versioned của Booking Service. [Contract](contracts/payment-http.md) · [Migration 003](../../services/booking-service/db/migrations/003_payments.sql)
