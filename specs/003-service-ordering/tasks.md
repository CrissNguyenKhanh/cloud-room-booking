# Tasks: 003 Service Ordering

## Phase 1 · Setup

- [x] T001 Tách worktree, chọn 007 tạm và xác minh baseline. [Audit](baseline-audit.md)
- [x] T002 Đối chiếu spec/plan/model/contract, Platform permissions và traceability. [Analysis](analysis.md)

## Phase 2 · Foundational

- [x] T003 Tạo `services/booking-service/db/migrations/007_service_orders.sql` theo toàn bộ `ServiceOrder` fields và constraints trong [data model](data-model.md). FR-003–FR-006, FR-008, FR-010.
- [x] T004 Gắn `service-order-controller.js`, permission Commerce, error/request ID và hai route tại `src/app.js`, `src/routes/index.js`. FR-003, FR-004, FR-008.

## Phase 3 · User Story 1

- [x] T005 [US1] Tạo `service-order-repository.js` và `service-order-service.js`: lock owner booking → service, cutoff DB, snapshot từ source. FR-001, FR-003–FR-005, FR-010.
- [x] T006 [US1] Tạo `tests/service-orders.test.js` cho happy/error auth, price, quantity, snapshot. AC-01–AC-05, AC-11.
- [x] T007 [US1] Tạo `src/api/http/serviceOrders.js` và wiring booking origin. FR-004, FR-005, FR-008.
- [x] T008 [US1] Thêm action cho H12 card/page, route form và chọn booking có phân trang, confirm giá/qty. FR-001–FR-002, FR-009, AC-06.

## Phase 4 · User Story 2

- [x] T009 [US2] Thêm unique replay, mismatch và read-back conflict trong repository/service. FR-006, AC-07–AC-08.
- [x] T010 [US2] Tạo `src/components/services/serviceOrderIntent.js` và gắn form: persist trước POST, lock đồng bộ, phục hồi sau lỗi/reload/session. FR-007, AC-07–AC-09.
- [x] T011 [US2] Viết test FE cho form, adapter và retry; test fake đường concurrent winner/read-back. AC-07–AC-09.

## Phase 5 · User Story 3

- [x] T012 [US3] Gắn GET projection owner từ ServiceOrder.id, user_id và trang `src/pages/ServiceOrderResultPage.jsx`. FR-003, FR-005, FR-008, AC-10–AC-11.
- [x] T013 [US3] Kiểm 404 own scope, snapshot bất biến và reload xác nhận bằng test. AC-10–AC-11.

## Phase 6 · Verification

- [x] T014 Chuẩn bị PostgreSQL harness opt-in và hướng dẫn concurrency/cutoff/clean/upgrade, ghi ngay `BLOCKED_ENVIRONMENT` cho execution. TC-16–TC-18.
- [x] T015 Chạy syntax, full BE, FE Vitest và production build; review scope và các regression H02/H12. AC-12, TC-15.
- [ ] T016 Chạy runtime PostgreSQL và browser real mode khi có đích riêng. TC-16–TC-19. `BLOCKED_ENVIRONMENT`.
- [x] T017 Ghi findings và evidence trong `final-review.md`, cập nhật trạng thái matrix. Giữ release pending.

Dependencies: T001→T002→T003/T004→T005; T006 theo T005; T007/T008 dùng contract; T009→T010→T011; T012/T013 dùng route và adapter; T014–T017 dùng cây kết hợp. MVP là form và HTTP create an toàn, sau đó bổ sung replay và đọc own trước bàn giao.
