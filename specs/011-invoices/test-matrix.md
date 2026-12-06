# Test matrix · 011

| Case | FR | AC | Task | Kiểm chứng |
| --- | --- | --- | --- | --- |
| TC-01 | 01,02,03 | 01,02,03 | T002/T003 | Snapshot, unique concurrent/retry, invalid payment và immutable. |
| TC-02 | 03,04,05 | 03,04,06 | T002/T003 | Issue→refund và refund→issue, một adjustment và một reversal. |
| TC-03 | 02,04,05 | 02,05,06 | T002/T003 | Race, rollback refund và rollback phát hành khi ghi credit lỗi. |
| TC-04 | 06 | 07 | T003 | Owner/legacy/role, GET read-only, envelope. |
| TC-05 | 07,08 | 08,09 | T004/T006 | Chromium customer + Admin, retry, refund, Billing, print 360/1280. |
| TC-06 | 09 | 10 | T002/T006 | Clean, upgrade 012→013, rerun và giữ Commerce snapshot. |
| TC-07 | 09 | 11 | T005/T006/T007 | 85 case cũ, full suites, syntax và production build. |

## Kết quả runtime

7/7 case 011 và 85/85 hồi quy đạt. [Workflow, ảnh và checksum](final-review.md#postgresql-chromium-và-hồi-quy)
