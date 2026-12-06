# Refunds HTTP contract · 010

| Method | Route | Quyền |
| --- | --- | --- |
| GET | /api/v1/refunds/me/bookings/:id | USER/CUSTOMER, ADMIN fallback, booking thuộc JWT subject. data null nếu chưa hoàn, 404 nếu khác chủ. |
| GET | /api/v1/refunds/staff/payments | RECEPTIONIST/MANAGER/ADMIN theo payments.read, page/limit, tùy chọn booking_id và filter ALL/ELIGIBLE/REFUNDED. Thứ tự created_at DESC, id DESC. |
| POST | /api/v1/refunds/staff/payments/:id | MANAGER/ADMIN, id là Payment UUID. Header Idempotency-Key, body strict gồm reason đã trim dài 1–500. |

Mutation thành công trả 201 và data gồm id, payment_id, booking_id, amount chuỗi VND, currency, provider, status, created_at, completed_at, reason và actor_id cho staff. Replay trả 200 kèm Idempotency-Replayed: true trước khi xét lại eligibility. Scope key theo actor. Cùng key khác payment hoặc reason trả 409 IDEMPOTENCY_KEY_REUSED. Payment đã hoàn với key khác trả 409 REFUND_ALREADY_EXISTS. Eligibility conflict trả REFUND_NOT_ELIGIBLE. Staff list trả payment lịch sử, booking state, eligibility và refund nullable. Chỉ MANAGER/ADMIN nhận actor_id và reason. Mã key được ẩn với mọi role. Response giữ Cache-Control: no-store, error envelope và X-Request-Id.

Billing room giữ paid_amount = net. Khi có refund thêm original_payment_amount, gross_paid_amount, refunded_amount, net_paid_amount. Phần cũ giữ shape khi chưa hoàn. Loyalty bổ sung transaction_type REVERSAL với points_delta chuỗi số nguyên âm. Payment API tiếp tục giữ SUCCEEDED lịch sử.
