# CloudStay 2.0 — Commerce & Membership roadmap

Phạm Công Hiền phụ trách Commerce & Membership trong Booking Service, schema `booking`, theo handoff tại `ad547e6`. Phân công dưới đây xác định người phụ trách chức năng. Phase, priority và milestone chỉ có hiệu lực khi nhóm duyệt riêng. [Commerce handoff](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/team/HIEN-COMMERCE-HANDOFF.md#L3) · [Module boundaries](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/MODULE-BOUNDARIES.md#L15)

## Phạm vi được giao

| Chức năng | Phạm vi milestone đã xác nhận |
| --- | --- |
| Payments | 001 · H02 Payment MOCK read/write theo contract hiện có. Phần mở rộng payment còn chờ phase/priority. |
| Refunds | Đã giao phụ trách. Chưa duyệt phase, priority hoặc số milestone. |
| Invoices | Đã giao phụ trách. Chưa duyệt phase, priority hoặc số milestone. |
| Vouchers | Đã giao phụ trách. Chưa duyệt phase, priority hoặc số milestone. |
| Promotions | Đã giao phụ trách. Chưa duyệt phase, priority hoặc số milestone. |
| Membership | Đã giao phụ trách. Các đề mục trong roadmap cũ chỉ là đề xuất. |
| Loyalty Points | Đã giao phụ trách. Các đề mục trong roadmap cũ chỉ là đề xuất. |
| Hotel Services | 002 · H12 Service Catalog read-only. Quản trị và các phần mở rộng chưa được duyệt. |
| Service Orders | Đã giao phụ trách. Đặt dịch vụ và quản lý đơn chưa được duyệt. |
| Revenue Statistics | Đã giao phụ trách. Chưa chốt phase, priority, số milestone hoặc route. |

## Milestone và đề xuất hiện có

| Milestone | Phạm vi | Trạng thái roadmap |
| --- | --- | --- |
| 001 | H02 Payment MOCK | Phase 1 · D-01–D-05 `APPROVED_BY_HIEN`. Runtime nội bộ PASS sau checkpoint 006. [H02 final review](../specs/001-h02-payment-mock/final-review.md) |
| 002 | H12 Service Catalog | Phase 1 · H12-D01–D03 `APPROVED_BY_HIEN`. Runtime nội bộ PASS theo H12-CR-01. Migration 006 tạm. [H12 final review](../specs/002-h12-service-catalog/final-review.md) |
| 003 | Service Ordering | Checkpoint phát triển nội bộ. Runtime nội bộ PASS do Technical Reviewer chấp nhận. 006 và 007 là TEMPORARY_MIGRATION_VERSION. [003 review](../specs/003-service-ordering/final-review.md) |
| 004 | Service Order Management | Triển khai nội bộ từ checkpoint 003. State rules PROPOSED cho nhóm. Runtime nội bộ PASS. [Đặc tả](../specs/004-service-order-management/spec.md) · [Backlog runtime](../specs/004-service-order-management/runtime-backlog.md) |
| 005 | Service Administration | Triển khai nội bộ từ checkpoint 004. Role/giả định tích hợp nhóm vẫn PROPOSED. Runtime nội bộ PASS. [Đặc tả](../specs/005-service-administration/spec.md) · [Backlog](../specs/005-service-administration/runtime-backlog.md) |
| 006 | Billing Integration | Tổng kết chi phí read-only. Nghiệm thu nội bộ 001–006 đạt 52/52. Settlement, checkout và phối hợp RBAC vẫn PROPOSED. [Đặc tả 006](../specs/006-billing-integration/spec.md) · [Runtime 001–005](../specs/005-service-administration/runtime-acceptance.md) |
| 007 | Membership Profile | Nghiệm thu nội bộ 9/9. Runtime tích lũy 61/61. [Final review](../specs/007-membership-profile/final-review.md) |
| 008 | Loyalty Points | Nghiệm thu nội bộ 11/11, runtime tích lũy 72/72. Policy và tích hợp chung còn đề xuất. [Final review](../specs/008-loyalty-points/final-review.md) |
| 009 | Membership Tiers & Benefits | Nghiệm thu nội bộ 6/6, runtime tích lũy 78/78. Chính sách chính thức và quyền lợi tích hợp giữ PROPOSED. [Final review](../specs/009-membership-tiers-benefits/final-review.md) |
| 010 | Refunds | Nghiệm thu nội bộ 7/7, runtime tích lũy 85/85. Policy refund và tích hợp Operations/Platform giữ PROPOSED. Migration 012 tạm. [Final review](../specs/010-refunds/final-review.md) |
| 011 | Invoices | Nghiệm thu nội bộ 7/7, runtime tích lũy 92/92. Policy chứng từ và tích hợp Platform/Operations giữ PROPOSED. Migration 013 tạm. [Final review](../specs/011-invoices/final-review.md) |
| 012 | Vouchers & Promotions | Nghiệm thu nội bộ 7/7, runtime tích lũy 99/99. Policy ưu đãi và tích hợp giữ PROPOSED. Migration 014 tạm. [Final review](../specs/012-vouchers-promotions/final-review.md) |
| 013 | Revenue Statistics | Nghiệm thu nội bộ 8/8, runtime tích lũy 107/107. Booking Service đọc dòng tiền MOCK, ưu đãi và phí dịch vụ theo kỳ; dashboard và CSV đã kiểm trên Chromium. Tích hợp namespace/RBAC Platform và settlement còn mở. [Final review](../specs/013-revenue-statistics/final-review.md) |
| 014 | Final Integration & Release | Commerce FEATURE COMPLETE / INTERNAL PASS, standalone 107/107. Candidate lab 112/112 + Docker PASS. Tích hợp chung cần lịch sử migration, writer check-in/out, shared session review và staging được cấp quyền. Shared production PENDING. [Final review](../specs/014-final-integration-release/final-review.md) |

Thứ tự 008–014 là đề xuất roadmap nội bộ. Tích hợp chung còn provisioning/RBAC, checkout và settlement, điều phối migration tạm, xác minh cloud. [Bằng chứng 52/52](../specs/006-billing-integration/final-review.md) Khi lập roadmap tiếp theo, nhóm duyệt phase, priority, số thứ tự và nội dung từng milestone. Tham chiếu [H02](../specs/001-h02-payment-mock/spec.md) và [H12](../specs/002-h12-service-catalog/spec.md) trong backend theo SHA đã được duyệt.

### Phase 1 Gate 3

Cây H02/H12 tích hợp qua regression BE, FE và production build. Đã kiểm thêm overlay Platform/RBAC `ad547e6`. Release readiness chờ PostgreSQL riêng, browser real mode và Docker/cloud do Thạch phối hợp. [Bằng chứng tích hợp](../specs/phase1/integration-review.md) · [Runtime runbook](../specs/phase1/runtime-verification-runbook.md)

### Revenue Statistics

Handoff ghi `/api/v1/reports/revenue*`, còn module boundaries ghi `/api/v1/manager/revenue*`. Khánh và Hiền chốt một namespace, quyền `reports.read` và cách tích hợp FE trong milestone doanh thu. Cả hai route đang ở mức đề xuất. [Handoff route](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/team/HIEN-COMMERCE-HANDOFF.md#L23) · [Module boundaries route](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/MODULE-BOUNDARIES.md#L20)
