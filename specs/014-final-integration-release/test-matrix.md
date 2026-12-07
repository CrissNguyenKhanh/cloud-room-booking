# FR–AC–Task–Test

| FR | AC | Task | Tiêu chí kiểm chứng |
| --- | --- | --- | --- |
| FR-01 | AC-01 | T01 | Fetch/audit, spec, candidate provenance và Git refs |
| FR-02 | AC-02 | T02 | Migration reconciliation và isolated upgrade/rerun |
| FR-03 | AC-03 | T03 | Platform guards, provisioning, session và cross-role |
| FR-04 | AC-04 | T04 | Operations và debt/refund, decision checkout |
| FR-05 | AC-05 | T05 | API inventory, event outbox, UI và demo |
| FR-06 | AC-06 | T06 | Perf, security review, local regression và build |
| FR-07 | AC-07 | T07 | 107 ca regression theo tree và runtime 014 |
| FR-08 | AC-08 | T08 | Docker/Compose, staging runbook, handover và source checkpoint |

Ca cũ 001–013 dùng inventory 107 ca của runtime lab. Ca mới dùng ID 014 và ghi rõ tree, role, môi trường, PASS/FAIL/BLOCKED.

| Ca 014 | FR / AC / Task | Kiểm chứng | Kết quả candidate |
| --- | --- | --- | --- |
| TC-01 | FR-02 / AC-02 / T02 | PG17 clean, Commerce + Platform upgrades, constraints, rerun và dữ liệu giữ nguyên | PASS |
| TC-02 | FR-04 / AC-04 / T04 | PG17 stay thắng khóa, refund từ chối, service debt giữ nguyên | PASS |
| TC-03 | FR-03 / AC-03 / T03 | Identity thật provision, locked/revoked, đổi role, expired, legacy | PASS |
| TC-04 | FR-03,05 / AC-03,05 / T03,T05 | Chromium MANAGER/RECEPTIONIST và Customer; 1280/360 | PASS |
| TC-05 | FR-05 / AC-05 / T05 | Booking + Payment + refund replay, outbox và Notification thực nhận đủ một lần | PASS |

107/107 standalone và 112/112 candidate với 107 ca cũ và 5 ca trên. Docker job độc lập PASS. Race qua HTTP chiều refund thắng, vận hành DB Operations gốc và cloud staging giữ blocker. [Final Review](final-review.md)
