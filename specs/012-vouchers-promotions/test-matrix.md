# Test matrix · 012

| Case | FR | AC | Task | Verification |
| --- | --- | --- | --- | --- |
| TC-01 | 01–03 | 01–03 | T002 | Giá fixed/bps, boundaries, invalid/expired/disabled, min/cap, tamper và quote stale. |
| TC-02 | 04–05 | 04–05 | T002/T003 | Legacy hash, same/different intent, quota race, per-user và overlap rollback. |
| TC-03 | 03,05–06 | 03,05–06 | T002/T003 | Promotion/voucher mutation, Membership ACTIVE/tier, INACTIVE và snapshot. |
| TC-04 | 07–08 | 07–08 | T003/T004 | Financial chain, RBAC/usage và private code. |
| TC-05 | 08–09 | 08–09 | T005/T007 | Browser Admin/Customer, 360/1280, apply, payment/refund/invoice, usage và Membership. |
| TC-06 | 10 | 10 | T002/T007 | Clean, upgrade 013→014, rerun, preserve legacy. |
| TC-07 | 10 | 11 | T006–008 | 92 ca cũ, full suites, syntax và build. |

## Kết quả runtime

7/7 case 012 và 92/92 hồi quy đạt. [Kết quả và artifact](final-review.md#runtime)
