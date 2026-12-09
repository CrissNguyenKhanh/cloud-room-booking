# Plan · Vouchers & Promotions 012

- D01 PROPOSED · Giảm tiền phòng MOCK trước booking. Floor basis points, không miễn phí bằng mã, một lựa chọn, consume khi commit và giữ lượt khi hủy/hoàn.
- D02 PROPOSED · Quote HMAC gắn user/stay/lựa chọn/giá và version. Luồng cũ giữ hash/contract. Luồng mới xác nhận đúng quote.
- D03 PROPOSED · Booking chứa snapshot và dùng chính dòng booking làm redemption. Lock intent → Room → Promotion → Voucher → Membership → Booking mới. Payment/Refunds khóa Booking hiện có trước Membership. Staff update version, voucher chỉ khóa dòng voucher.
- D04 PROPOSED · Dùng promotions.manage, policy tier 009, 014 thuộc Booking Service, không mở settlement/Revenue.

Constitution check giữ service boundaries, versioned SQL, RBAC và traceability. Analyze đối chiếu conflict price/quota, retry mơ hồ, immutability, old hash và consumer Billing. Runtime GitHub Actions PG17 và Chromium dùng đúng SHA, không chạy database chung.
