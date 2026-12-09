# Runtime acceptance · Commerce 001–005

**44 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** H12-CR-01 được `APPROVED_BY_HIEN` cho phạm vi tích hợp nội bộ.

- BE thử nghiệm `365e986ac33fc0ee3e1b43f99932864e883e0d23`, tree `7b7abbcf1a2567a076e1c4cb4711c0aa86a7bd2b`. FE checkpoint 005 `af5e9289a0b480a57b647d3394e7cdc7028c7ec2`.
- PostgreSQL 17, môi trường clean/upgrade riêng, booking 001–009 và rerun PASS. Năm harness opt-in đều thực thi và PASS. BE 154 PASS, FE 193/193 PASS, syntax và production build PASS.
- Run giữa `47664183353` có H12/TC-19 PASS và hai case lỗi vì browser dùng chung trang sau khi guest được chuyển sang login. Harness được sửa để mở lại catalog và gỡ request hold ngay cả khi case lỗi. App BE/FE checkpoint 005 giữ nguyên cây source.
- Tham chiếu chung cho mọi hàng trong bảng. [Run 47664568080](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47664568080) · [Artifact 15994366800](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47664568080/artifacts/15994366800) · [Change record](../002-h12-service-catalog/changes/catalog-ordering-integration.md) · [Bằng chứng 43/44 trước reconciliation](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/9b8b26613bf1a56969ea61381022538fdfa95bf6/specs/005-service-administration/runtime-backlog.md)

| Case | Kết quả | Bằng chứng |
| --- | --- | --- |
| 003/TC-16 | PASS | upgrade 006 to 007 and verify references and quantity constraints |
| 003/TC-17 | PASS | 003 PostgreSQL order idempotency harness |
| 003/TC-18 | PASS | price and availability lock races in both orders and database checkout cutoff |
| 003/TC-19 | PASS | customer follows AVAILABLE CTA, creates, reconciles and reloads own receipt on two viewports |
| 004/TC-13 | PASS | upgrade 007 to 008 and verify allowed audit plus constraints |
| 004/TC-14 | PASS | competing transition plus booking cancellation owned by another connection |
| 004/TC-15 | PASS | audit constraint failure rolls back state, replay survives later action |
| 004/TC-16 | PASS | staff lifecycle and customer tracking use real PostgreSQL on two viewports |
| 005/TC-09 | PASS | upgrade 008 to 009 through production runner, rerun and verify snapshots |
| 005/TC-10 | PASS | 005 PostgreSQL optimistic-update and lock harness |
| 005/TC-11 | PASS | price and availability lock races in both orders and database checkout cutoff |
| 005/TC-12 | PASS | catalog admin edits real rows and public/own screens on desktop and mobile |
| H02/TC-02 | PASS | payment success, GET and additional key preserve one paid row |
| H02/TC-03 | PASS | live FAILURE renders browser status and persists one failed attempt |
| H02/TC-04 | PASS | live FAIL_ONCE retry and same-key replay preserve two distinct attempts |
| H02/TC-06 | PASS | concurrent same/different key while the real provider is gated |
| H02/TC-07 | PASS | concurrent same/different key while the real provider is gated |
| H02/TC-08 | PASS | terminal FAILED/SUCCEEDED replay remains same snapshot, no rows added |
| H02/TC-12 | PASS | committed SUCCESS then lost response, GET only reconciliation |
| H02/TC-13 | PASS | committed FAILED then lost response, GET keeps old key until POST replay |
| H02/TC-16 | PASS | browser without stored intent stays read-only while guarded recovery CLI changes exactly one stale row |
| H02/TC-17 | PASS | missing, expired and foreign JWT preserve payment table |
| H02/TC-18 | PASS | cancelled booking retains readable failure history and cannot be paid or replayed |
| H02/TC-19 | PASS | cancellation and finalization in both commit orders |
| H02/TC-20 | PASS | payment success, GET and additional key preserve one paid row |
| H02/TC-21 | PASS | payment client validation and zero amount cannot persist |
| H02/TC-22 | PASS | fixture-specific outcomes survive rollback, replay and fresh service instances |
| H02/TC-24 | PASS | cross-booking replay and paid owner/admin cancellations are denied |
| H02/TC-25 | PASS | late provider result exceeds the 2-second budget and cannot replace FAILED |
| H02/TC-26 | PASS | stopped Node process, restart before and after deadline, same-key recovery |
| H02/TC-27 | PASS | database clock crosses deadline while finalization waits on booking lock |
| H02/TC-28 | PASS | stale row is recovered only by same key and late finalization cannot change either attempt |
| H02/TC-29 | PASS | clean migration ledgers and safe rerun |
| H02/TC-30 | PASS | upgrade 001–003 to 005 preserves fixture and ledger |
| H02/TC-32 | PASS | real-mode FAIL_ONCE success is durable in Booking Result and My Bookings |
| H02/TC-33 | PASS | stale row is recovered only by same key and late finalization cannot change either attempt |
| H12/TC-10 | PASS | catalog read-only public namespace retains rows |
| H12/TC-15 | PASS | catalog SQL constraints and fixture validator reject invalid inputs |
| H12/TC-16 | PASS | clean catalog endpoint before any fixture |
| H12/TC-17 | PASS | upgrade 005 to 006 and preserve existing fixture |
| H12/TC-18 | PASS | catalog seeding rerun preserves unrelated PostgreSQL row and rejects mismatched target |
| H12/TC-19 | PASS | H12-CR-01 guest catalog, live reload, scoped CTA and zero writes |
| H12/TC-20 | PASS | public real catalog delay and retry, broken/null images, keyboard and responsive layout |
| H12/TC-22 | PASS | H12 real PostgreSQL harness: same-name ordering and fixture rerun |

**Release NOT READY.** Platform/RBAC, phối hợp migration 006–009 và xác minh cloud còn mở.
