# Test matrix · 009

| Case | AC | Lớp | Kiểm tra |
| --- | --- | --- | --- |
| TC-01 | AC-01/02/06/07 | Unit, PG | Biên ngưỡng, rounding, max, số lớn, cùng snapshot và catalog. |
| TC-02 | AC-03/04/06/07 | PG | Success/replay/failed, commit cạnh tranh, pause/resume, giữ ledger/payment snapshot, không có financial effects. |
| TC-03 | AC-05/06 | HTTP, PG | Scope, RBAC, legacy JWT, no-store, opt-in cũ/mới, mutation không có. |
| TC-04 | AC-03/04/08 | FE, browser | Customer enroll, STANDARD qua SILVER/GOLD/PLATINUM bằng payment, reload/retry, failed, pause/resume và history. |
| TC-05 | AC-05/07/08 | FE, browser | Admin detail, eligibility và catalog, error/retry và responsive. |
| TC-06 | AC-09 | BE/FE/PG/browser | Full suites, syntax/build và 72 case trước. |

| FR | AC | Task | Test |
| --- | --- | --- | --- |
| FR-01 | AC-01/02/03 | T002/003/006 | TC-01/02/04 |
| FR-02 | AC-03/04/06 | T002/003/006 | TC-01/02/03 |
| FR-03 | AC-07 | T002/004/006 | TC-01/02/05 |
| FR-04 | AC-05/06 | T003/006 | TC-03/05 |
| FR-05 | AC-04/08 | T004/005/006 | TC-04/05 |
| FR-06 | AC-09 | T005/006/007 | TC-06 |

## Kết quả runtime

`TC-01` đến `TC-06` đều PASS. Regression 001–008 đạt 72/72, nghiệm thu tích lũy đạt 78/78. [Bằng chứng từng case, workflow và artifact](final-review.md#postgresql-và-chromium)
