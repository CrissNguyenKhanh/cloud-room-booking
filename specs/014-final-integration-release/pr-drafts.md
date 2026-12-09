# Nội dung PR dự thảo — Commerce & Membership

## Backend — Milestone 014 Final Integration & Release Readiness

- [Nhánh bàn giao BE](https://github.com/CrissNguyenKhanh/cloud-room-booking/tree/codex/014-final-integration-release) · [Nhánh bàn giao FE](https://github.com/CrissNguyenKhanh/MiroCloudFE/tree/codex/014-final-integration-release)
- [Candidate BE](https://github.com/CrissNguyenKhanh/cloud-room-booking/tree/codex/014-integration-candidate) · [Candidate FE](https://github.com/CrissNguyenKhanh/MiroCloudFE/tree/codex/014-integration-candidate)
- Phạm vi: Giữ Commerce 001–013, đối chiếu Platform/Operations trên candidate, bổ sung tài liệu migration, role, runtime, rollout và rollback.
- Review bắt buộc: Khánh kiểm tra auth và contracts, Thạch kiểm tra ledger/deployment, Nam xác nhận giao diện ghi stay và lock. Các nhánh candidate phục vụ review, cần phối hợp trước khi tích hợp vào nhánh chung.
- [Nghiệm thu và blockers](final-review.md) · [Migration map](migration-reconciliation.md)

## Frontend — Milestone 014 Navigation and load performance

- [Nhánh bàn giao FE](https://github.com/CrissNguyenKhanh/MiroCloudFE/tree/codex/014-final-integration-release) · [Nhánh bàn giao BE](https://github.com/CrissNguyenKhanh/cloud-room-booking/tree/codex/014-final-integration-release)
- [Candidate FE](https://github.com/CrissNguyenKhanh/MiroCloudFE/tree/codex/014-integration-candidate) · [Candidate BE](https://github.com/CrissNguyenKhanh/cloud-room-booking/tree/codex/014-integration-candidate)
- Phạm vi: Lazy-load route đơn dịch vụ, giữ giao diện và xử lý quyền hiện có. Candidate giữ cả điều hướng Commerce và Operations.
- Kiểm tra: Vitest, production build, Chromium 360/1280, Customer/ADMIN/MANAGER/RECEPTIONIST theo evidence và giới hạn trong Final Review.
