# Baseline audit · Invoices 011

BE 47c7b07 · FE 0d17312 · Lab f23eb53 · run 47681075327. Baseline 85/85 runtime.

- Migrations 002/003, PaymentService và BookingRepository lưu ngày ở booking và snapshot amount/currency/paid_at ở payment. Finalization giữ khóa Booking → Payment. SUCCEEDED là lịch sử sau hoàn.
- 012_refunds.sql và refunds.js lưu refund riêng, dùng khóa Booking → Payment và trigger REVERSAL. Refund, cancel và outbox nguyên tử. Billing 006/010 đọc booking/payment/refund/đơn hoàn thành cùng statement; paid_amount là net.
- Booking Result và My Bookings hiện có điểm vào cho khách. Staff Refunds có lịch sử payment, dialog, retry và billing; chưa có phát hành chứng từ.
- Commerce handoff cấp /api/v1/invoices cho Booking Service. Platform matrix có payments.read và payments.manage; chưa có quyền invoice riêng. API conventions giữ no-store, envelope và X-Request-Id.
- Operations hiện chưa có contract tích hợp xác minh tất toán kỳ lưu trú hoặc thanh toán phí dịch vụ. 013 chưa xuất hiện ở các Git refs đã fetch và vẫn là số tạm.
