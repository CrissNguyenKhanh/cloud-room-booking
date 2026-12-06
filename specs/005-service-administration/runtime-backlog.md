# Commerce & Membership · Runtime backlog

**44 case duy nhất theo cặp milestone/TC.** Giữ 40 case của checkpoint 004 và thêm 4 case 005. Một lần cấp lab hoặc chuẩn bị fixture có thể phục vụ nhiều case.

| Milestone | Case | Số lượng |
| --- | --- | --- |
| H02 | TC-02–04, TC-06–08, TC-12–13, TC-16–22, TC-24–30, TC-32–33. [Ma trận](../001-h02-payment-mock/test-matrix.md) | 24 |
| H12 | TC-10, TC-15–20, TC-22. [Ma trận](../002-h12-service-catalog/test-matrix.md) | 8 |
| 003 | TC-16–19. [Ma trận](../003-service-ordering/test-matrix.md) | 4 |
| 004 | TC-13–16. [Backlog 004](../004-service-order-management/runtime-backlog.md) | 4 |
| 005 | TC-09 clean/upgrade 009; TC-10 CAS đồng thời; TC-11 order/catalog price và availability race; TC-12 browser real-mode. [Ma trận](test-matrix.md) | 4 |

**Cập nhật 06/12/2026.** Tái nghiệm thu 44/44 PASS theo H12-CR-01. Bảng bên dưới giữ bằng chứng lịch sử 43/44 của run 47661443113. [Kết quả mới](runtime-acceptance.md)

## Kết quả kiểm chứng runtime

**43 PASS · 1 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** Kết quả của mọi hàng bên dưới thuộc workflow run `47661443113`, attempt 1, job `146119649839`. Workflow báo failure vì giữ nguyên tiêu chí H12/TC-19. Artifact có ma trận JSON/Markdown, log harness và regression, cùng ảnh Chromium từ lab. GitHub giữ artifact 3 ngày. [Workflow run](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47661443113) · [Artifact 15993195745](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47661443113/artifacts/15993195745)

| Đầu vào | Commit |
| --- | --- |
| BE checkpoint 005 | `d230d52b2e4c92b1dd3c657506505dc54b156106` |
| BE đã chạy workflow | `0a40acfc386ea006bfd4bd1da1b927c38548930d` |
| FE checkpoint 005 | `af5e9289a0b480a57b647d3394e7cdc7028c7ec2` |

GitHub-hosted Ubuntu 24.04 chạy Node.js 24 và PostgreSQL 17 tạm thời. Hai database clean và upgrade dùng dữ liệu tổng hợp, role lab và ba schema Identity, Booking, Notification. Booking clean 001–009, nâng cấp từng chặng, rerun và ledger đều PASS. Bản SQL Booking 001–003 dùng cho upgrade đã đối chiếu với `e49f53a`. Năm harness PostgreSQL chạy với opt-in riêng, mỗi harness PASS và 0 skipped.

Regression BE có 154 PASS và 5 opt-in skip trong lệnh chạy mặc định. Năm harness đó đã chạy riêng trong bước PostgreSQL. Syntax BE, FE 193/193, Vite production build và Backend CI đều PASS. [Backend CI](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47661443112)

Browser Chromium dùng ba service thật, database lab và FE build real mode đúng SHA. Kiểm chứng payment, đối soát khi mất phản hồi, catalog public, đặt và theo dõi đơn, xử lý đơn và quản trị catalog qua hai viewport 360/1280. Tài khoản quản trị là `ADMIN` do Identity checkpoint 005 cấp. Luồng đăng nhập `MANAGER` phụ thuộc Identity/Platform RBAC vì schema hiện chỉ cấp `USER` và `ADMIN`.

| Case | Trạng thái | Bằng chứng trong run |
| --- | --- | --- |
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
| H12/TC-19 | FAIL | public PostgreSQL catalog fields and live reload checked against the original H12 no-CTA criterion |
| H12/TC-20 | PASS | public real catalog delay and retry, broken/null images, keyboard and responsive layout |
| H12/TC-22 | PASS | H12 real PostgreSQL harness: same-name ordering and fixture rerun |
| 003/TC-16 | PASS | upgrade 006 to 007 and verify references and quantity constraints |
| 003/TC-17 | PASS | 003 PostgreSQL order idempotency harness |
| 003/TC-18 | PASS | price and availability lock races in both orders and database checkout cutoff |
| 003/TC-19 | PASS | customer creates, reconciles one lost POST and reloads own receipt on two viewports |
| 004/TC-13 | PASS | upgrade 007 to 008 and verify allowed audit plus constraints |
| 004/TC-14 | PASS | competing transition plus booking cancellation owned by another connection |
| 004/TC-15 | PASS | audit constraint failure rolls back state, replay survives later action |
| 004/TC-16 | PASS | staff lifecycle and customer tracking use real PostgreSQL on two viewports |
| 005/TC-09 | PASS | upgrade 008 to 009 through production runner, rerun and verify snapshots |
| 005/TC-10 | PASS | 005 PostgreSQL optimistic-update and lock harness |
| 005/TC-11 | PASS | price and availability lock races in both orders and database checkout cutoff |
| 005/TC-12 | PASS | catalog admin edits real rows and public/own screens on desktop and mobile |

## Finding còn mở

- **LOW · H12/TC-19.** Khách thấy giá 0 và giá dương, hai trạng thái, mô tả, ảnh hợp lệ và dữ liệu cập nhật sau reload. Tiêu chí H12 gốc yêu cầu không có CTA. FE checkpoint 005 có CTA **Đặt dịch vụ** do luồng đặt dịch vụ 003 đưa vào. Giữ kết quả FAIL và chuyển tiêu chí tích hợp này cho nhóm đối chiếu với phạm vi 003. [Ma trận H12](../002-h12-service-catalog/test-matrix.md) · [Đặc tả 003](../003-service-ordering/spec.md)

**Release NOT READY.** Số migration 006–009 vẫn ở trạng thái `TEMPORARY_MIGRATION_VERSION`. Các quyết định tích hợp dùng chung, Platform/RBAC và kiểm chứng cloud phối hợp với Thạch còn mở. Billing Integration 006 giữ `PROPOSED`. [Decision register](decisions.md) · [Roadmap](../../docs/commerce-membership-roadmap.md)
