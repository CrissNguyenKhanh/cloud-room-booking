# Baseline audit · Vouchers & Promotions 012

BE 60dd99a, FE 6d0b97b, lab bb76821, run 47685748538 với 92/92 PASS.

- BookingService.create tính room rate × nights, BookingRepository lưu snapshot và exclusion constraint 002 chống chồng ngày.
- bookingRequestHash dùng room_id, ngày nhận/trả và guests. PaymentService lấy booking.total_price. Trigger 011 tính EARN khi amount khớp total_price.
- Refunds lấy payment amount, reversal từ EARN lịch sử. Invoices dùng snapshot payment/refund. Billing dùng booked_amount = booking.total_price, paid_amount = net.
- Membership ACTIVE và qualifying EARN + REVERSAL đã dùng policy hạng 009.
- Checkout có idempotency ref và price estimate. Booking Result, My Bookings và Billing có adapter sẵn.
- Handoff chọn Booking Service và /api/v1/promotions*, /api/v1/vouchers*. Platform matrix cấp promotions.manage cho MANAGER/ADMIN. Chưa thấy migration 014 sau fetch refs.
