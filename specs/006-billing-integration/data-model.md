# Data model · 006

| Nguồn thuộc schema booking | Sử dụng |
| --- | --- |
| `bookings.id/user_id/status/total_price` | Ranh giới đọc và giá phòng đã ghi nhận. `total_price` BIGINT VND không âm. |
| `payments.booking_id/user_id/status/amount` | Chỉ dòng SUCCEEDED cùng booking/owner. Partial unique index migration 003 giữ nhiều nhất một dòng. Amount phải đúng tiền phòng có thể thu. |
| `service_orders.booking_id/user_id/status/service_name/quantity/unit_price/total_amount` | Chỉ dòng COMPLETED cùng booking/owner. Giá snapshot integer; tổng GENERATED BIGINT. Thứ tự `created_at ASC, id ASC`. |

Bảng chỉ dùng lại từ 001–009. Không tính từ bảng catalog và không cần lưu snapshot tổng kết riêng. Tổng kết phản ánh một snapshot đọc PostgreSQL. Đọc không lấy row lock. Các thao tác ghi hiện hữu vẫn giữ thứ tự lock và constraint của H02/004. Một lượt đọc concurrent có thể thấy trạng thái trước hoặc sau commit. Reload lấy projection mới. Version 006–009 giữ TEMPORARY_MIGRATION_VERSION.
