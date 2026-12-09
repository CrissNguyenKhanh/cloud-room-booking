# Plan · Invoices 011

## Clarify

- D01 PROPOSED · Chứng từ nội bộ cho tiền phòng MOCK. Staff phát hành chủ động. Snapshot booking gồm mã và ngày nhận/trả phòng tại thời điểm phát hành. Tiền và thời điểm thanh toán lấy từ nguồn lịch sử.
- D02 PROPOSED · Natural key theo Payment UUID, không cần Idempotency-Key cho payload rỗng. Sequence toàn cục và unique constraints. Bản gốc có một adjustment nếu refund tồn tại, theo cả hai thứ tự.
- D03 PROPOSED · Dùng payments.read/manage. Owner đọc bằng JWT subject, legacy USER được hỗ trợ. Nhóm xác nhận quyền khi tích hợp.
- D04 PROPOSED · Postgres migration 013 tạm, chưa tích hợp checkout/settlement, print ở trình duyệt.

## Approach và Constitution Check

Booking Service sở hữu SQL, trigger và API. Hai writer dùng Booking → Payment, trigger ghi adjustment trước khi kết thúc transaction đang thực thi. Chứng từ append-only từ nguồn có FK trong cùng schema. API trả decimal string. Read giữ tiền gốc tách reconciliation từ liên kết adjustment chung snapshot. Frontend tái sử dụng design system, sử dụng browser print. GitHub Actions chạy lab PG17 và Chromium bằng đúng SHA.

## Analyze

FR-01–09 và AC-01–11 có mapping trong test-matrix.md. Trọng tâm review là bảo vệ snapshot database, race issuance/refund, rollback sau lỗi trigger, quyền in/đọc, tính độc lập Billing và migration ledger 012. Không thay flow H02 hoặc 010 ngoài trigger tích hợp trong 013.
