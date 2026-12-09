# Data model · 011

booking.invoices giữ UUID, sequence number CS-MOCK-n, document_type, payment_id, optional refund_id/reference_id, snapshot booking ID/code/dates, VND amount BIGINT dương, transaction_at và issued_at/issued_by. ROOM_PAYMENT tham chiếu payment, REFUND_ADJUSTMENT tham chiếu refund và bản gốc cùng payment. Adjustment có amount dương, được khấu trừ trong reconciliation.

FK cùng schema, unique lọc theo payment cho bản gốc và unique refund/reference cho adjustment. Validation trigger đối chiếu snapshot với nguồn. Append-only trigger chặn sửa/xóa. Booking code/dates lấy lúc phát hành gốc; adjustment sao chép bản gốc. Issue time là clock DB. Điều chỉnh tự động có provenance actor của refund và giữ thời gian giao dịch refund, kể cả phát hành lịch sử. Không ghi room catalog, Identity profile hoặc dữ liệu thanh toán nhạy cảm.
