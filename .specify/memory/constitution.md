<!--
Sync Impact Report
Version: 0.1.0 → 0.1.1 (dự thảo)
Updated: làm rõ fixture và recovery, nâng cấp dữ liệu test, nguồn đặc tả theo Git SHA và quyền duyệt baseline.
Templates: dùng template chuẩn Specify CLI 1.4.4 cho Gate 1. Khi nhóm phê duyệt,
kiểm tra Constitution Check của plan template với mười nguyên tắc bên dưới.
Deferred: TODO(RATIFICATION_DATE) — điền sau khi nhóm phê duyệt constitution.
-->

# CloudStay 2.0 Constitution

## Nguyên tắc

### I. Spec-First Development

Mỗi milestone PHẢI có đặc tả, phạm vi, FR, AC và câu hỏi mở. Gate 1 duyệt đặc tả, Gate 2 duyệt kế hoạch và tasks, sau đó mới triển khai. Với codebase hiện có, audit và đối chiếu đặc tả với hành vi thực tế trước khi đề xuất thay đổi.

### II. API Contract Stability

PHẢI giữ tương thích `/api/v1`, `/internal/v1`, error envelope và luồng `X-Request-Id`. Thay đổi contract PHẢI được lead và các bên sử dụng duyệt, có bằng chứng contract test và hướng dẫn tương thích khi cần.

### III. Service Ownership & Data Isolation

Mỗi service PHẢI build và deploy độc lập, sở hữu schema và migration của mình. Giao tiếp liên service qua contract. Cấm cross-schema FK và import runtime code từ service khác. Bảo toàn tính đúng của booking bằng transaction và constraint PostgreSQL.

### IV. Versioned SQL Migration

Thay đổi schema PHẢI có migration SQL có phiên bản trong service sở hữu, review với owner và kiểm chứng trên database cô lập. Kiểm tra đường đi từ DB sạch và từ phiên bản dữ liệu được hỗ trợ, có đối chiếu dữ liệu trước/sau. Việc chạy migration trên database dùng chung cần được nhóm điều phối và phê duyệt.

### V. Test-Driven Verification

Mỗi thay đổi PHẢI có phương án kiểm chứng theo AC. Viết test cho phần thiếu trước khi triển khai khi khả thi. Chạy các test và syntax check bị ảnh hưởng trước commit, đồng thời kiểm tra build/lint nếu có script phù hợp.

### VI. Security & Authorization

Backend PHẢI xác thực JWT, kiểm tra ownership và chính sách quyền. Giá, trạng thái nghiệp vụ và recovery do service sở hữu quyết định. Secret, token, credential và `.env` thật phải nằm ngoài Git và client. Điều khiển kịch bản demo phải gắn với fixture đã định danh và môi trường demo được phép. Recovery và test ghi dữ liệu chỉ chạy tại môi trường đã được owner xác nhận.

### VII. End-to-End Consistency

FE và BE PHẢI thống nhất contract và cách diễn giải trạng thái, retry và lỗi. Kết quả chưa xác nhận giữ cùng intent cho đến khi đối chiếu có căn cứ. Luồng xuyên hệ thống cần được kiểm chứng qua browser, HTTP và PostgreSQL thật trong môi trường cô lập, với baseline và cấu hình được ghi lại.

### VIII. Minimal Scope & No Overengineering

Tái sử dụng chức năng đã có và chỉ thay đổi phần đạt mục tiêu milestone. Giữ ba service hiện có và frontend ở repo riêng. Trong phase này, cấm thêm broker, gateway, fixed container IP hoặc outbox worker chạy liên tục.

### IX. Team Collaboration & Safe Git Workflow

Tôn trọng `docs/team-ownership.md`. Lead và owner liên quan PHẢI xác nhận baseline và quyết định ảnh hưởng ranh giới sở hữu. Tạo nhánh riêng sau Gate 2 và chuẩn bị diff độc lập để review qua PR. Giữ nguyên thay đổi hiện có của đồng đội và tuân thủ quyền commit, push, merge của nhóm.

### X. Evidence-Based Acceptance

Chỉ ghi PASS cho hành vi đã kiểm chứng, kèm commit, lệnh, môi trường và kết quả. Nêu giới hạn của fake repository, mocked HTTP và jsdom. Gate 3 đối chiếu AC với bằng chứng và ghi rõ phần còn `UNVERIFIED`.

## Review và quản trị

- Gate 1 duyệt FR, AC, phạm vi, các quyết định mở và baseline tích hợp. Mỗi quyết định ghi `PROPOSED`, `APPROVED` hoặc `REJECTED` kèm người duyệt và bằng chứng. Gate 2 duyệt kế hoạch, contract, tasks và phương án kiểm chứng. Gate 3 duyệt bằng chứng phát hành.
- Repo backend là vị trí được đề xuất cho đặc tả chung H02. Repo frontend tham chiếu tài liệu chuẩn theo Git SHA backend đã được duyệt.
- Constitution áp dụng sau khi nhóm phê duyệt. Mọi sửa đổi sau phê duyệt cần PR, lý do và đánh giá ảnh hưởng. Dùng MAJOR khi thay đổi nguyên tắc không tương thích, MINOR khi bổ sung nghĩa vụ, PATCH khi làm rõ nội dung.

**Phiên bản** `0.1.1` · **Trạng thái** Dự thảo · **Cập nhật** 06/12/2026
