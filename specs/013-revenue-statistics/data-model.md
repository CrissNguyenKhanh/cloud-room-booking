# Data model — Read model

| Nguồn | Kỳ | Chỉ số |
| --- | --- | --- |
| booking.payments | paid_at | SUM(amount), count cho MOCK VND SUCCEEDED |
| booking.refunds | completed_at | SUM(amount), count cho MOCK VND SUCCEEDED |
| booking.bookings | created_at | count tất cả, SUM original/discount/total_price theo pricing snapshot hoặc legacy |
| booking.service_orders | status_changed_at | SUM(total_amount), count cho COMPLETED (phí đã phát sinh chưa thu) |

Từng nguồn GROUP BY kỳ trước khi JOIN lịch, một statement dùng chung snapshot. Kỳ trước chỉ cần số liệu dòng tiền. PostgreSQL SUM bigint là numeric. Số nguyên từ SQL sang Node là text. Totals, chênh lệch, average làm tròn và phần trăm làm bằng BigInt. Giữ migration 001–014, không sửa dữ liệu lịch sử.
