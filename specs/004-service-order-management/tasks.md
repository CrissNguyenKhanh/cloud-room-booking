# Tasks · 004 Service Order Management

## Setup and foundation
- [x] T001 Xác minh checkpoint 003, refs và quyền Platform. [Baseline audit](baseline-audit.md)
- [x] T002 Xác minh traceability và scope. [Analysis](analysis.md)
- [x] T003 Thêm 008 và audit constraints. FR-003, FR-004, FR-007.
- [x] T004 Gắn guard/route Commerce tại app/router. FR-001, FR-002, FR-005.

## US1 · Staff read
- [x] T005 [US1] Tạo projection, search/filter/list/detail tại management repository/controller. FR-001, FR-002, AC-01–AC-03.
- [x] T006 [US1] Thêm staff API adapter, table, filters và pagination vào frontend. FR-002, FR-006, AC-07.

## US2 · State machine
- [x] T007 [US2] Thêm state machine, booking→order lock, version và replay/atomic audit. FR-003, FR-004, FR-007, AC-04–AC-06.
- [x] T008 [US2] Thêm staff detail/history và dialog với retry cùng intent. FR-006, AC-03, AC-07.
- [x] T009 [US2] Kiểm HTTP và FE role, transitions, conflict, audit và retry.

## US3 · Own status
- [x] T010 [US3] Thêm own-list, mở rộng receipt/status adapter. FR-005, FR-007, AC-08–AC-09.
- [x] T011 [US3] Kiểm ownership, regression H02/H12/003 và responsive.

## Review
- [x] T012 Chạy syntax, BE/FE suite/build, diff check, Spec Kit và backlog. AC-09.
- [ ] T013 Kiểm PostgreSQL thật/real-mode browser khi có lab · BLOCKED_ENVIRONMENT.
