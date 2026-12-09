# Hiền Commerce — Integration handover

Checkpoint local, 2026-12-09. **HIEN NOT READY FOR RELEASE** cho tới khi hoàn tất các gate được ghi bên dưới. Không suy diễn kết quả Cloud từ QA local.

## Nhánh và nguồn

| Repository | Branch | Baseline HEAD trước merge | Hiền source / MERGE_HEAD |
| --- | --- | --- | --- |
| Backend | `integration/hien-commerce` | `20cba2499b0f2704f3cd2a0a3ae591d96066ff3c` | `ba77a1e324cad618c20064847074085518ffcd8e` |
| Frontend | `integration/hien-commerce` | `c6768be4be6d46dd2236c297960ac4f3a2d4bd89` | `5ea463084ed0548664aa61ca60da4cfd30587769` |

Hai source đã được fetch/xác minh. Tiếp tục hai merge có sẵn của Antigravity, không tạo lại branch và không nhập integration-candidate/Thạch. Hai merge đã commit local, không còn unmerged index/MERGE_HEAD. BE merge `d62524f3ac66a7afd289aea710aad4629a162025`; FE merge `b53eb0040f5d3a212f7fd77f1e1c26fa2db24bae`. Code checkpoint sau QA: BE `499919ec03323dc7aea3eb6eec653ef754ab245c`, FE `058c766f8f876d3624d6d95913a09a980eaced00`. Các commit tiếp theo chỉ lưu hồ sơ bàn giao.

## Antigravity đã làm trước bàn giao

- Nhập chuỗi 13 module Commerce và tài liệu/spec/test từ source Hiền vào baseline Khánh + Nam.
- Đổi 9 migration sang 009–017; giữ baseline 001–008.
- Kết hợp nội dung 7 conflict BE và 6 conflict FE trong working tree nhưng chưa stage; cập nhật RBAC/`req.verifiedIdentity`, nav và cờ transfer ban đầu.
- Chưa có integration commit. Không có bằng chứng merged-result đã qua toàn bộ QA. Snapshot patch/index/source trước Codex được giữ tại `D:/rms/cloudstay-work/recovery/`, không chứa `.env` và không commit.

## Codex đã hoàn thành

- Tích hợp catalog, đặt/xử lý/quản trị dịch vụ, billing, membership, loyalty, tier/benefit, refund, invoice, voucher/promotion, revenue và MOCK payment hiện có.
- Giữ auth/session revocation/RBAC chung. Controller Commerce dùng verified Identity; legacy USER được normalize tại adapter chung. Không cấp rộng quyền staff.
- Sửa trigger NULL bypass: thiếu transaction context phải chặn thay đổi phòng. Context gắn đúng booking/target, stay CHECKED_IN và phòng cùng hạng; transaction giữ nguyên toàn bộ pricing snapshot. Transfer khác hạng có ưu đãi trả 409, chờ chính sách nghiệp vụ.
- Chặn tạo/tiếp nhận/xử lý dịch vụ sau early checkout bằng kiểm tra stay trong transaction khóa booking. Replay idempotency cũ vẫn trả đơn cũ.
- Bổ sung migration runner exact host allowlist, owner/database/TLS/override guards, prerequisite/ledger, advisory lock/timeout, DDL + grants + verification + ledger trong một transaction. Có kiểm tra function EXECUTE, relation/trigger/constraint/sequence và số hàng baseline; bảo toàn legacy `003_reviews.sql`.
- Customer Commerce vào AccountLayout; staff Commerce dùng DashboardLayout và navigation theo quyền. Giữ Operations/Admin/Support routes, LogoutResetWatcher, auth guards, N15 stay requests.
- Bổ sung VI/EN cho 684 thông điệp không rỗng (635 thông điệp nguồn cùng pagination, payment status, API errors, action labels) và các formatter; đã kiểm tra parity/interpolation đệ quy. Nhãn/status/CSV/revenue phải đọc ngôn ngữ tại thời điểm hiển thị, không đóng băng khi import module.
- Tạo Docker QA riêng và các harness DB/API/baseline compatibility. Không dùng mock API để che lỗi dữ liệu live.

## Conflict và file quan trọng

BE: `.env.local.example`, Booking `src/app.js`, `src/config/env.js`, `controllers/booking-controller.js`, `repositories/booking-repository.js`, `routes/index.js`, `services/booking-service.js`. Kết hợp config/router/transaction của Commerce với middleware, Operations routes và baseline service contracts.

FE: `src/App.jsx`, `src/components/common/Header.jsx`, `src/api/client.js`, `src/api/config.js`, `src/api/http/index.js`, `src/pages/MyBookingsPage.jsx`. Giữ các route/guard baseline và thêm Commerce qua adapter/layout chung. Đã review thêm `src/api/http/bookings.js` và `src/utils/date.js`.

Các thay đổi Codex tập trung ở trigger017, Operations repository/service, Commerce service-order repositories/service, migration runner, syntax runner, các script `scripts/commerce-integration`, locale/adapters/pages Commerce và docs HIEN. Danh sách chính xác nằm trong merge commit và `git show --stat`.

Untracked `psql` ở BE, `ui-dialog-hook-review.txt`, `ui-full-review.patch`, `ui-review.patch` ở FE được giữ nguyên và không stage. Browser artifacts, cấu hình/fixture có tài khoản QA tổng hợp nằm ngoài commit.

## Migration mapping

| Hiền trước tích hợp | Integration |
| --- | --- |
| 006_hotel_services.sql | 009_hotel_services.sql |
| 007_service_orders.sql | 010_service_orders.sql |
| 008_service_order_management.sql | 011_service_order_management.sql |
| 009_service_catalog_administration.sql | 012_service_catalog_administration.sql |
| 010_memberships.sql | 013_memberships.sql |
| 011_loyalty_points.sql | 014_loyalty_points.sql |
| 012_refunds.sql | 015_refunds.sql |
| 013_invoices.sql | 016_invoices.sql |
| 014_vouchers_promotions.sql | 017_vouchers_promotions.sql |

Baseline 001–008 được so với baseline Git, không sửa nội dung. Chỉ PostgreSQL QA đã chạy 001–017; **chưa kết nối/migrate production**.

## Bằng chứng đã có

| Gate | Kết quả quan sát |
| --- | --- |
| BE unit regression | 248 PASS, 0 FAIL: Booking154 + Identity39 + Notification55; Booking có thêm5 opt-in PG case skip khi không bật harness |
| PG opt-in harness | 5/5 PASS độc lập, không còn skip trong lượt harness |
| PostgreSQL QA | 13 nhóm PASS, gồm fresh/upgrade/legacy/rerun/runtime grants/trigger/transfer/payment/refund/rollback COMMIT |
| API E2E live Docker | 20 nhóm PASS; 7 role, IDOR, concurrency, revocation, Commerce + Operations + support/livechat REST |
| Baseline binary trên schema17 | Search/booking/payment/ops cũ hoạt động; discounted transfer cũ HTTP500 và rollback, nên cần maintenance window |
| FE full Vitest cuối | 287/287 PASS, 0 FAIL, 59/59 file, fork pool1 worker; giữ toàn bộ baseline Google test |
| FE rerun authorization | Lượt đầu bị từ chối quyền; Leader sau đó yêu cầu tiếp tục tự chấp nhận trong phạm vi local. Đã rerun thành công; không còn blocker quyền thực thi local |
| Vite build | PASS trên source cuối, heap512MB; heap192MB trước đó OOM. Còn warning bundle chính >500KB, không có lỗi biên dịch |
| Browser live local | Đã chạy Customer login/catalog VI→EN/voucher/booking/MOCK payment/mobile390; Receptionist check-in; Customer đặt2 suất dịch vụ; Receptionist nhận/bắt đầu/hoàn tất; billing140000; voucher transfer giữ room snapshot90000; checkout; Manager issue invoice90000 và mở revenue |
| Browser route matrix | 64 kiểm tra route/access PASS, đủ7 vai trò, 0 pageerror trong3 batch đã hoàn tất. Không đồng nhất route smoke với việc bấm mọi form |
| WebSocket QA | 5 nhóm PASS: auth Customer/Support, chat2 chiều + ACK idempotency, cross-user join bị chặn, Notification push thật, locked/revoked không AUTH được socket mới |
| Browser flow DB reconciliation | PASS dưới booking_app: CHECKED_OUT đúng phòng đích, voucher/promotion/snapshot90000 giữ nguyên; completed service50000, invoice90000, earn9 điểm duy nhất |
| Cloud E2E | Chưa chạy; khoảng thiếu Nam Stage3.4–5/ADMIN vẫn còn |

Machine-readable evidence: `HIEN-DATABASE-QA-RESULTS.json`, `HIEN-API-QA-RESULTS.json`, `HIEN-POSTGRES-HARNESS-RESULTS.json`, `HIEN-BASELINE-COMPATIBILITY.json`, `HIEN-BROWSER-QA-RESULTS.json`, `HIEN-REALTIME-QA-RESULTS.json`, `HIEN-LOCAL-VALIDATION-SUMMARY.json`. Browser screenshots ở FE `output/playwright/` chỉ local. Không coi lịch sử specs/final-review cũ hoặc workflow `commerce-runtime-verification` pin SHA/migration cũ là kết quả merged integration.

## Môi trường và lệnh tái hiện

- PostgreSQL QA: `cloudstay-hien-qa-pg`, loopback55435; project `cloudstay-hien-qa`, network riêng. Identity/Booking/Notification:3101/3102/3103, FE real API:5175. Baseline Booking compatibility binary:3104.
- Owner `neondb_owner`; runtime `booking_app`, `identity_app`, `notification_app` không có superuser/CREATEDB/CREATEROLE/REPLICATION. Server QA chạy riêng với migrate, NODE_ENV=production, payment demo=false.
- Private synthetic config ngoài Git: `D:/rms/cloudstay-work/qa-config.json`, `qa-runtime.env`, fixtures và browser-private code/log. Không in hoặc commit các tệp đó.
- BE: `npm --prefix services/<service> run check`; `npm --prefix services/<service> test` cho cả3 service. Windows QA dùng Node heap192MB và test concurrency1.
- DB/API: `node scripts/commerce-integration/local-qa.mjs`, `postgres-harnesses.mjs`, `api-qa.mjs`, `realtime-qa.mjs`, `baseline-qa.mjs`. Các lệnh có guard chỉ instance QA; không reset DB khi chạy lại.
- FE: `npm run test:run -- --pool=forks --maxWorkers=1 --testTimeout=15000 --hookTimeout=15000` (đã PASS); `npm run build` với Node heap512MB. Vite dùng `VITE_USE_MOCK_API=false`, 3 API URL loopback QA và image host allowlist.
- ENV Commerce mới: `SERVICE_CATALOG_IMAGE_HOSTS` (BE), `VITE_SERVICE_CATALOG_IMAGE_HOSTS` (FE); `PAYMENT_MOCK_DEMO_ENABLED=false` ở production. Không cấu hình lab/demo fixtures trên production.
- Migration CLI dùng `CLOUDSTAY_OWNER_DATABASE_URL`, mặc định `--dry-run`; `--apply` cần `CONFIRM_CLOUDSTAY_DB_HOST` khớp tuyệt đối. Không đặt owner URL vào runtime service.

## Release / blocker / next step

1. Local integration/QA đã hoàn tất; merge parents đúng nguồn, không còn conflict. Xem SHA code checkpoint ở trên và `HIEN-LOCAL-VALIDATION-SUMMARY.json`. Main/origin-main giữ nguyên baseline; chỉ còn các untracked được bảo toàn của Antigravity.
2. Full FE regression đã PASS bằng fork pool. Lỗi window.location của lượt vmThreads trước đó là khác biệt test harness; không sửa test Google, không skip test và không phát triển Google Login. Đã khôi phục nhãn VI action để giữ hành vi baseline và bổ sung lỗi refund còn thiếu.
3. Đối chiếu Cloud E2E Stage3.4–5 và ADMIN khi có ủy quyền kiểm thử môi trường đó. Không thực hiện write production trong phiên này.
4. Production không tương thích rolling-migrate trước cho discounted transfer. Dùng maintenance window: đóng write, owner migration, BE mới, FE mới, smoke, rồi mở write. Chi tiết backup/rollback/fix-forward trong [HIEN-RELEASE-RUNBOOK.md](HIEN-RELEASE-RUNBOOK.md).
5. Direct Neon hostname do Leader suy ra, cần đối chiếu Neon Console trước khi dùng. Hai host chính xác đã allowlist; mọi endpoint Miro và host khác bị chặn. Chưa có thao tác production nào được phép ở checkpoint này.

Không push, merge main, deploy, migration/write production, reset database, xóa thay đổi Antigravity, nhập Thạch, hoặc phát triển Google Login/AI. Phí dịch vụ hiện còn ở mục uncollected; invoice MOCK phản ánh room payment/refund, không gộp thành tiền dịch vụ đã thu.
