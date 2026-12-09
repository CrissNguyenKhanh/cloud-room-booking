# Data model · 010

booking.refunds giữ UUID, payment_id, amount BIGINT, VND, MOCK, trạng thái SUCCEEDED, actor UUID, idempotency key và reason, created_at/completed_at. Booking/owner suy ra từ payment. Unique payment và actor/key. FK nội bộ khớp payment id, amount, currency, provider và trạng thái SUCCEEDED. Refund append-only.

Ledger thêm refund_id và reverses_transaction_id cho REVERSAL. Một reversal duy nhất theo refund và EARN. Trigger của refund lấy EARN hợp lệ sau khi khóa Membership, sao chép snapshot và ghi âm toàn bộ số điểm. Constraint và trigger xác minh nguồn, EARN/refund, số điểm, thời điểm và metadata. Ledger cũ vẫn append-only. Không backfill.

Balance là SUM signed. Lifetime EARN giữ nguyên. Qualifying gồm EARN và REVERSAL tương ứng để có thể bổ sung redemption về sau. Billing giữ booked_amount, paid_amount là net, thêm original/gross/refunded/net vào breakdown khi đã hoàn.
