# Test matrix · Membership Profile 007

Runtime 9/9 PASS, regression 52/52 PASS. [Final review và evidence](final-review.md)

| Case | AC | Lớp | Bằng chứng |
| --- | --- | --- | --- |
| TC-01 | AC-01, AC-11 | HTTP/PG | GET null và own sau enroll, ledger không đổi khi GET. |
| TC-02 | AC-02, AC-11 | PG | Concurrent cùng user, retry cùng ID/code, khác user mã khác. |
| TC-03 | AC-03, AC-05, AC-06, AC-08 | HTTP/PG | Strict inputs, JWT invalid/expired/roles, live role/status, envelope. |
| TC-04 | AC-04, AC-11 | PG | Opt-out/reactivate, stale/invalid transition, race, retain code/joined_at. |
| TC-05 | AC-07, AC-08 | HTTP/PG | Manager/Admin filter, prefix, page, detail, no-store/read-only. |
| TC-06 | AC-11, AC-12 | PG | 001–010 clean, 009→010 upgrade, rerun và constraints. |
| TC-07 | AC-09 | FE/browser | Customer opt-in, pause/resume, confirmation, reload và responsive. |
| TC-08 | AC-10 | FE/browser | Staff tìm/lọc, xem chi tiết, empty/error/retry và responsive. |
| TC-09 | AC-12 | BE/FE/PG/browser | 52 case trước đó, full suites, syntax và build. |

| FR | AC | Task | Test |
| --- | --- | --- | --- |
| FR-01 | AC-01, AC-05, AC-08 | T003, T008 | TC-01, TC-03 |
| FR-02 | AC-02, AC-03, AC-06 | T002, T003, T005, T008 | TC-02, TC-03, TC-07 |
| FR-03 | AC-03, AC-04, AC-06 | T003, T005, T008 | TC-03, TC-04, TC-07 |
| FR-04 | AC-07, AC-08 | T004, T006, T008 | TC-05, TC-08 |
| FR-05 | AC-03, AC-05, AC-06, AC-08 | T003, T004, T008 | TC-03, TC-05 |
| FR-06 | AC-09, AC-10 | T005–T008 | TC-07, TC-08 |
| FR-07 | AC-11, AC-12 | T002, T007–T009 | TC-06, TC-09 |
