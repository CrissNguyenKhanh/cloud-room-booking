# Test matrix · 010

| Case | FR | AC | Task | Runtime |
| --- | --- | --- | --- | --- |
| TC-01 | 01,02,03 | 01,02,03 | T002/T003 | Full refund, same/different key, payment gốc, cancellation/outbox. |
| TC-02 | 02,03 | 02,04 | T002/T003 | Khóa booking/cancellation/service orders và rollback khi ledger hỏng. |
| TC-03 | 04,05 | 05,06 | T002/T004 | Đảo điểm đúng snapshot, INACTIVE, không EARN, lifetime và tier. |
| TC-04 | 06,07 | 07,08,09 | T003/T004 | Own/staff/legacy JWT, billing snapshot, privacy. |
| TC-05 | 08 | 10 | T005/T007 | Chromium Admin refund, retry/reload và Customer billing+loyalty 360/1280. |
| TC-06 | 09 | 11 | T002/T007 | Migration clean, upgrade 011, rerun và dữ liệu an toàn. |
| TC-07 | 09 | 11 | T006/T007/T008 | 78 case cũ, syntax, full suites, build. |

## Kết quả runtime

TC-01 đến TC-07 PASS. Hồi quy 001–009 đạt 78/78, tổng 85/85. [Kết quả từng case và artifact](final-review.md#bằng-chứng-postgresql-và-chromium)
