# Data model · 012

booking.promotions gồm quy tắc giảm, thời gian, quota, visibility, điều kiện ACTIVE/tier, version và actor. booking.vouchers gắn promotion, code chuẩn uppercase unique, active/version. Booking lưu promotion_id, voucher_id và pricing_snapshot. Dòng booking chính là redemption; unique booking đảm bảo một ưu đãi, index promotion_id/user_id phục vụ quota. FK cùng schema. Snapshot giữ original/discount/final dạng decimal string, policy và hạng lúc đặt. Trigger chặn sửa/xóa snapshot hoặc giá gốc/giá cuối của booking ưu đãi. Booking cũ giữ null, không backfill.

booked_amount giữ nghĩa số tiền phòng đã chốt sau ưu đãi (booking.total_price). charged_amount vẫn là final của booking chưa hủy, 0 khi hủy. paid_amount là net. Gross từ payment SUCCEEDED, refund độc lập. Revenue sau này dùng original, discount, gross/refund/net riêng.
