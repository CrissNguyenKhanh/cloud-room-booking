# Milestone 014 — Final Integration & Release Readiness

**Owner** Hiền · **Branch** `codex/014-final-integration-release` · 07/12/2026

## User stories

- **US1** Nhóm cần một candidate tái lập được để đánh giá Commerce cùng Platform và Operations.
- **US2** Quản lý, lễ tân và khách cần truy cập đúng chức năng trên bundle production trong lab.
- **US3** Reviewer cần đối chiếu provenance, migration, runtime, blockers và chuẩn bị bàn giao.

### FR-01

Ghim provenance 013, kiểm remote và giải xung đột theo từng file.

- **AC-01** SHA/merge-base, Git tree và ref push khớp. Branch nguồn được giữ.

### FR-02

Lập bản đồ migration theo nội dung và ledger.

- **AC-02** Clean + hai hướng nâng cấp khả thi + rerun trên PostgreSQL 17. Không tự hợp thức hóa lịch sử Operations/shared.

### FR-03

Kiểm permissions, provisioning và session.

- **AC-03** MANAGER/RECEPTIONIST dùng Identity thật khi có thể. Kiểm expired, locked, revoked, role change, legacy/ownership và staff boundaries; ghi phạm vi revocation.

### FR-04

Đối chiếu stays, refund và service debt.

- **AC-04** Stay hiện có cản refund, pending/unsettled service debt tách riêng. Kiểm race HTTP ở mức contract khả dụng; khuyết check-in/out là blocker P0.

### FR-05

Giữ API/event/evidence và UX Commerce.

- **AC-05** Chỉ một Revenue path, BOOKING_CREATED/CANCELLED đến Notification, giữ trace id. Browser 360/1280, print và session.

### FR-06

Kiểm chất lượng và hiệu năng bundle.

- **AC-06** Full suite, production build, review tiền, lock, query, credential redaction; baseline bundle có số đo.

### FR-07

Chạy lại 107 ca và bổ sung ca 014.

- **AC-07** Mỗi tree có evidence riêng. Historical assertions và bằng chứng 013 giữ nguyên.

### FR-08

Bàn giao và điều kiện phát hành.

- **AC-08** Ba Docker images cùng smoke nếu khả thi; staging pending nếu thiếu quyền; PR drafts, rollback và bốn trạng thái tách riêng.

## Scope

Giữ nghiệp vụ 001–013. Tích hợp thử nghiệm các source được ghim. Checkout/settlement, việc chọn số migration phát hành, thay đổi contract nhóm và quyền staging cần owner tương ứng.
