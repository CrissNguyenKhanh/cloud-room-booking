# Commerce & Membership · Runtime backlog

Tổng **40 case theo ID riêng**. Mỗi dòng dùng prefix milestone để phân biệt số TC trùng giữa feature. Các điều kiện lab dùng chung một đợt bàn giao đích và không thêm case mới vào tổng.

| Milestone | Case runtime còn thiếu | Tổng |
| --- | --- | --- |
| H02 Payment MOCK | TC-02–04, TC-06–08, TC-12–13, TC-16–22, TC-24–30, TC-32–33. [Ma trận H02](../001-h02-payment-mock/test-matrix.md) | 24 |
| H12 Service Catalog | TC-10, TC-15–20, TC-22. [Ma trận H12](../002-h12-service-catalog/test-matrix.md) | 8 |
| 003 Service Ordering | TC-16–19. [Ma trận 003](../003-service-ordering/test-matrix.md) | 4 |
| 004 Service Order Management | TC-13–16. [Ma trận 004](test-matrix.md) | 4 |

**Trạng thái** `BLOCKED_ENVIRONMENT`. Cần lab PostgreSQL clean/upgrade do owner cấp riêng, đối chiếu số 006–008 và quyền migration/fixture/cleanup. Sau đó dùng browser real mode cho các case tương ứng. Docker/cloud vẫn phối hợp với Thạch khi tới bước tích hợp. [Quickstart 004](quickstart.md) · [Runbook Phase 1](../phase1/runtime-verification-runbook.md)
