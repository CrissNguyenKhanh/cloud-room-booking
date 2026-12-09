# Test Matrix · 004

| Case | FR / AC | Evidence |
| --- | --- | --- |
| TC-01 | FR-001 · AC-01 | JWT, staff/own matrix, non-staff denial. |
| TC-02 | FR-002 · AC-02 | Staff list search, filter, time, pagination/empty, validation. |
| TC-03 | FR-002 · AC-03 | Staff detail/limits, audit fields, request ID. |
| TC-04 | FR-003 · AC-04 | Allowed chain and cancellation with reason. |
| TC-05 | FR-003 · AC-04 | Invalid transition and terminal protection. |
| TC-06 | FR-003 · AC-05 | Booking eligibility for confirm/start, complete/cancel exceptions. |
| TC-07 | FR-004 · AC-06 | Version stale, replay same tuple, mismatch, audit and lock sequence with fake. |
| TC-08 | FR-005 · AC-08 | Own list/receipt and no foreign orders. |
| TC-09 | FR-006 · AC-07 | Staff filters, dialog action, retry and refreshed state. |
| TC-10 | FR-005, FR-006 · AC-07–AC-08 | Customer UI, loading/error states and responsive. |
| TC-11 | FR-007 · AC-09 | Full H02/H12/003 regression, syntax/build, placement replay. |
| TC-12 | FR-007 · AC-05, AC-09 | Diff scope and unchanged booking/payment/notification. |
| TC-13 | FR-003, FR-004 · AC-04–AC-06 | PG 007→008, clean and rerun, constraint and atomic audit. |
| TC-14 | FR-003, FR-004 · AC-05–AC-06 | PG locks across two clients, booking cancel/cutoff. |
| TC-15 | FR-004 · AC-06 | PG rollback on audit failure, replay when later state changed. |
| TC-16 | FR-001, FR-002, FR-005–FR-006 · AC-01–AC-03, AC-07–AC-08 | Browser real mode staff/customer 360/1280. |

**Runtime** TC-13–TC-16 `BLOCKED_ENVIRONMENT`.


TC-01–TC-12 có bằng chứng fake HTTP, unit, Vitest, UI smoke hoặc kiểm diff. Xem [Local Final Review](final-review.md).
