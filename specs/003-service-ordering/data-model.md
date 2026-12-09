# Data model · 003 Service Ordering

## ServiceOrder (booking.service_orders)

| Field | Ràng buộc |
| --- | --- |
| ServiceOrder.id | UUID PK do DB sinh, định danh xác nhận. |
| ServiceOrder.booking_id | UUID FK booking.bookings(id) cùng schema. |
| ServiceOrder.service_id | UUID FK booking.hotel_services(id) cùng schema. |
| ServiceOrder.user_id | UUID owner từ JWT và booking đã khóa, không có FK sang Identity. |
| ServiceOrder.service_name | Text snapshot không rỗng, tối đa 120, lấy từ catalog. |
| ServiceOrder.quantity | Smallint 1–10. |
| ServiceOrder.unit_price | Integer VND 0–2.147.483.647, snapshot catalog. |
| ServiceOrder.total_amount | Bigint GENERATED ALWAYS AS unit_price::bigint × quantity; tối đa 21.474.836.470, safe integer JS. |
| ServiceOrder.currency | VND. |
| ServiceOrder.status | PLACED; không có transition trong 003. |
| ServiceOrder.idempotency_key | Text 8–128 theo alphabet contract, UNIQUE cùng user_id; không trả ra DTO. |
| ServiceOrder.created_at | Timestamptz, clock DB tại insert. |

Booking là nguồn owner/status/checkout; catalog là nguồn name, price, currency, availability. Invariant khi ghi: giữ booking FOR UPDATE và service FOR SHARE, kiểm clock DB sau locks tại INSERT. Replay cùng tuple booking/service/quantity đọc snapshot cũ; mismatch 409. Không cập nhật booking, payment, catalog hoặc outbox. 007 là migration tạm sau 006. [Contract](contracts/service-order-http.md)
