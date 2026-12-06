# Contract triển khai và kiểm chứng — H02

**Trạng thái** `DRAFT` · **Nguồn contract** [API contract Gate 1](../api-contract.md) · **Phê duyệt liên quan** D-01, D-03 và D-04 đang `PROPOSED`

Contract Gate 1 giữ vai trò tham chiếu duy nhất cho shape, status codes và semantics public. File này khóa các invariant mà test integration và FE phải kiểm chứng.

| Boundary | Invariant triển khai |
| --- | --- |
| `POST /api/v1/bookings/:id/payments` | Owner JWT, UUID, `Idempotency-Key` chuẩn, JSON `provider: "MOCK"` tùy chọn. `201 {data}` cho attempt mới gồm `FAILED` nghiệp vụ, `200 {data}` cho replay hoặc active. Same-key replay trả `Idempotency-Replayed: true`. Key khác khi active chỉ nhận `PENDING`/`SUCCEEDED`, không được gắn key mới. |
| `GET /api/v1/bookings/:id/payment` | Owner JWT, UUID, `200 {data: payment\|null}`. GET đọc latest theo booking, không đối chiếu key và không sửa attempt. Status DB được giữ ngay cả khi `PENDING` đã quá hạn. |
| Recovery qua same-key POST | Chạy sau auth/ownership/payable và kiểm tra khớp key. Nếu attempt stale `PENDING` được chuyển `FAILED`, trả cùng payment ID, `200` và replay header. Nhánh key khác giữ response active hiện có và không recovery. |
| Replay phía FE | Một GET hợp lệ sau kết quả POST chưa rõ là điều kiện để khách gửi lại. `FAILED` từ GET không chứng minh quan hệ với intent. `FAILED` từ POST cùng intent xác nhận thất bại. `200` hoặc `201` đơn lẻ không xác nhận thành công. |
| Lỗi và request tracing | Giữ `X-Request-Id` và envelope hiện tại. Giữ `400 VALIDATION_ERROR`, `401`, `404 BOOKING_NOT_FOUND`, `409 BOOKING_NOT_PAYABLE`, `409 IDEMPOTENCY_KEY_REUSED`. Cancel sau thành công vẫn `409 PAID_BOOKING_CANNOT_CANCEL`. Không dựa vào exposed header CORS để FE xác định `FAILED`. |
| Cấu hình và vận hành | Không nhận demo mode, amount hoặc recovery qua public request. Đường vận hành Booking lab nhận đúng payment UUID trong CLI nội bộ, xác minh quyền/DB/fixture rồi gọi cùng transaction recovery. Không xuất key, JWT, DB URL hoặc credentials. |

**Bằng chứng dự kiến** Chạy các test contract trong [test matrix](../test-matrix.md), đối chiếu HTTP response với trạng thái DB. Bằng chứng baseline [đã ghi](../baseline-audit.md) dùng code và test của snapshot.
