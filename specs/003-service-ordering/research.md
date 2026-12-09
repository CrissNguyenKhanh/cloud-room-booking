# Research · 003 Service Ordering

| Quyết định | Lý do | Phương án đã xem xét |
| --- | --- | --- |
| Booking/Commerce sở hữu `booking.service_orders`; dùng H12 và own bookings | Handoff và MODULE-BOUNDARIES xác nhận. Không nhân bản catalog hoặc quyền sở hữu. | Service mới, client-only state, SQL cross-schema. |
| CONFIRMED, ngày checkout lớn hơn hôm nay ở Asia/Ho_Chi_Minh; quantity 1–10 | Tài liệu không chốt khung đặt/quantity. Quy tắc rõ, có thể đảo ngược và hợp baseline. Giữ PROPOSED ở nhóm. | Cửa sổ theo giờ, trả phòng 12 giờ, đòi prepaid, capacity theo ngày. |
| Booking FOR UPDATE → service FOR SHARE; conditional INSERT đọc clock DB | Cancel giữ booking lock; FOR SHARE chặn update price/status. Thứ tự nhất quán. Khóa và constraint chạy ở PostgreSQL. | FOR KEY SHARE không chặn UPDATE giá. NOW() đóng tại đầu transaction. |
| Unique (user_id,key), một SELECT riêng sau conflict | READ COMMITTED lấy snapshot mới ở statement kế tiếp. CTE cùng statement có thể không thấy winner. | Retry tạo key khác, check in-memory, one-CTE read-back. |
| Catalog/booking UI và JWT guard dùng lại; API thêm hai thao tác | Platform cho CUSTOMER/ADMIN quyền own, normalize legacy USER; staff manage khác own. Auth stateless theo AUTH-CONTRACT. | Policy RBAC mới, Identity round trip, thêm own-list hoặc booking-eligibility route. |
| Form lưu booking/service/qty/key trước POST | Cùng payload khi retry, được gửi kể cả booking hoặc service đã đổi. Phân vùng backend/user/service. | Tạo key mới sau timeout hoặc restore chỉ một key không có payload. |

Review nghiên cứu gồm khóa/transaction, frontend và Platform/ad547e6. Không thay matrix dùng chung. Ref hiện có chứa version 006 H12; 007 chỉ là version tạm. [Audit](baseline-audit.md) · [Decisions](decisions.md)
