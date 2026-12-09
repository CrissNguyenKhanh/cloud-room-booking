# Loyalty ledger · 008

`booking.loyalty_point_transactions` có UUID id, membership_id FK và source_payment_id FK trong Booking, transaction_type EARN, BIGINT points_delta, BIGINT eligible_amount_vnd, earn_rate_vnd, policy_version, membership_version và created_at. Unique index từng payment cho EARN, CHECK tiền và floor chính xác. Dòng đã ghi không được UPDATE hoặc DELETE. Milestone reversal có thể thêm loại transaction có dấu và tham chiếu tới dòng EARN, kèm unique/check hạn chế tổng hoàn và giữ số dư không âm.

Policy ROOM_MOCK_V1 được cấp từ một SQL function bất biến để trigger và API dùng cùng nguồn. Trigger khóa Membership sau booking và payment. Không có cache. Một câu SQL dùng một snapshot, tính SUM chính xác và lấy trang history có thứ tự theo created_at DESC, id DESC. Đọc SUM và COUNT dạng text. Trigger được cài bằng 011, chỉ xử lý transition mới, không scan hoặc backfill.
