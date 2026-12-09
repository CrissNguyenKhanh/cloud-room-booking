# Baseline audit · Refunds 010

BE d7fd771, FE 7752aae, lab d7579e8 và run 47675163785 (78/78). Đối chiếu checkpoint với refs Platform và Operations.

| Source | Hành vi và khoảng trống |
| --- | --- |
| 003_payments.sql, PaymentService, BookingRepository | Một attempt PENDING/SUCCEEDED mỗi booking. Tiền phòng từ snapshot, khóa Booking → Payment, SUCCEEDED giữ làm lịch sử. |
| BookingService.cancel, utils/stay | Route hủy cũ trả PAID_BOOKING_CANNOT_CANCEL. Khách được hủy trước giờ nhận phòng 14:00 ICT ít nhất 24 giờ. |
| 007/008 Service Orders | Create và transitions khóa booking cha. Đơn khác CANCELLED vẫn có nghĩa vụ hoặc phí cần xử lý riêng. |
| Billing 006 | Một statement đọc room, payment và đơn hoàn thành. JSON cũ dùng paid_amount trong giới hạn số nguyên an toàn và chưa có refund. |
| 010/011, LoyaltyRepository, policy 009 | EARN append-only, BIGINT dương, một EARN mỗi payment. Tier đọc từ qualifying, chưa có reversal. |
| FE BookingResult, PaymentPanel, BillingSummary, LoyaltyPanel | Kết quả booking giữ payment gốc. Billing chưa hiển thị khoản hoàn và Loyalty adapter chỉ nhận EARN. |
| Platform handoff và matrix | /api/v1/refunds*, payments.manage dành cho MANAGER/ADMIN. |
| Nam Operations refs | Có booking.stays với CHECKED_IN/CHECKED_OUT, chưa có trên checkpoint 009. Tích hợp settlement và khóa check-in cần phối hợp. |

Không tìm được version 012 trong refs backend sau fetch. Số migration 012 là TEMPORARY_MIGRATION_VERSION. Baseline booking 001–011 giữ nguyên.
