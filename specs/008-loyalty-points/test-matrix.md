# Test matrix · 008

Runtime 11/11 PASS, regression 61/61 PASS. [Final review và bằng chứng](final-review.md)

| Case | AC | Lớp | Kiểm tra |
| --- | --- | --- | --- |
| TC-01 | AC-01, AC-02 | PG | Rule ACTIVE, floor, dưới ngưỡng, PENDING/FAILED, INACTIVE, booking-only, trước tham gia/policy. |
| TC-02 | AC-03, AC-06 | PG | Concurrent finalize, duplicate replay và unique source. |
| TC-03 | AC-04 | PG | Enrollment race trước/sau commit. |
| TC-04 | AC-04 | PG | Deactivate trước/sau khóa và reactivate. |
| TC-05 | AC-05 | PG | Lỗi ledger, rollback, stale recovery, late result và attempt mới. |
| TC-06 | AC-06, AC-07, AC-09 | PG, FE | BIGINT, SUM, pagination, snapshot, append-only. |
| TC-07 | AC-08, AC-09 | HTTP, PG | Own, staff role matrix, unauthorized, projection, no-store. |
| TC-08 | AC-06, AC-12 | PG | 010→011, clean, rerun, preserved rows và empty ledger. |
| TC-09 | AC-10 | FE, browser | Enroll → paid → replay/reload → failed → inactive success → reactivate success. |
| TC-10 | AC-11 | FE, browser | Admin đọc policy, balance, history; responsive, loading/empty/error/retry. |
| TC-11 | AC-13 | BE, FE, PG, browser | 61 runtime trước, full suite, syntax/build. |

| FR | AC | Task | Test |
| --- | --- | --- | --- |
| FR-01 | AC-01/02 | T002–T003, T006–T007 | TC-01, TC-09 |
| FR-02 | AC-02/04 | T002–T003, T006 | TC-01, TC-03/04 |
| FR-03 | AC-03/05 | T002–T003, T006 | TC-02/05 |
| FR-04 | AC-06/07 | T002, T004, T006 | TC-02/06/08 |
| FR-05 | AC-07/08/09 | T004–T006 | TC-06/07 |
| FR-06 | AC-10/11 | T005, T007–T008 | TC-09/10 |
| FR-07 | AC-12/13 | T002, T006, T008–T009 | TC-08/11 |
