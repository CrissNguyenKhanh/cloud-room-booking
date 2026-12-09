# API · Tổng kết chi phí

| GET | Quyền |
| --- | --- |
| `/api/v1/payments/bookings/:id/summary` | CUSTOMER, legacy USER, ADMIN trên booking chính mình. |
| `/api/v1/payments/staff/bookings/:id/summary` | RECEPTIONIST, MANAGER, ADMIN có quyền xem booking/payment. |

**200** `Cache-Control: no-store` và `{data: {booking_id, currency, room, services, totals}}`.

- `currency` là `VND`. Mọi amount là số nguyên JSON từ 0 đến `Number.MAX_SAFE_INTEGER`.
- `room` gồm `booked_amount, charged_amount, paid_amount, due_amount, status`. `status` là `PAID`, `UNPAID` hoặc `NOT_DUE`.
- `services` gồm `items, charged_amount, paid_amount, due_amount, status`. `paid_amount` là 0 trong 006, `status` là `UNPAID` khi tổng dương hoặc `NOT_DUE`. Mỗi item gồm `id, service_name, quantity, unit_price, total_amount` theo snapshot của đơn COMPLETED.
- `totals` gồm `charged_amount, paid_amount, due_amount`. Phí phải trả bằng khoản đã tính phí trừ khoản đã xác nhận trả. Khi hủy, phòng chỉ giữ `booked_amount` để tham chiếu. Chi phí dịch vụ đã hoàn thành giữ nguyên.
- HTTP GET không nhận tổng tiền client. Không có thao tác ghi hoặc thanh toán tại các path này. Không chiếu user info, provider reference, idempotency key hay staff audit.

**Lỗi** envelope hiện tại và `X-Request-Id`. 400 cho UUID sai. 401 cho thiếu JWT hoặc subject không hợp lệ. 403 cho role ngoài quyền. 404 `BOOKING_NOT_FOUND` giống nhau khi thiếu hoặc khác owner. 409 `BILLING_DATA_INVALID` khi tiền bất hợp lệ/vượt miền an toàn hoặc payment thành công mâu thuẫn với tiền phòng. 500 cho lỗi đọc bất ngờ. Response thành công và lỗi nghiệp vụ summary đều dùng `no-store` sau middleware xác thực.
