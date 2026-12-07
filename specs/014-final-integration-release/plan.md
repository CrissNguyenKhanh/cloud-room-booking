# Plan

1. Kiểm source theo từng owner, merge-base và chênh lệch migration.
2. Giữ branch bàn giao từ 013. Candidate riêng, hai merge parent trên backend và calendar merge trên frontend nếu giải xung đột được.
3. Kiểm migration theo ledger đầy đủ tên. Chỉ sử dụng map lab dưới quyền GitHub-hosted. Nếu lịch sử khác map đã biết, dừng trước khi migrate.
4. Rà soát middleware dùng chung và selective compatibility. Thay đổi Commerce giữ ownership và policy 001–013.
5. Chạy Node.js/npm Windows, PostgreSQL 17 và Chromium production trên lab. Giữ regression 107; tách evidence standalone/candidate.
6. Đối chiếu Docker và bàn giao plain Markdown. Cloud chỉ chạy khi có staging cấp quyền.

Constitution 0.1.1 áp dụng cho đặc tả, API version, service boundaries, migration, test, auth/security và Git evidence. Kết quả nhóm và release lưu riêng.
