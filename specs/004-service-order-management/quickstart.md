# Quickstart · 004

Windows cục bộ: BE `npm run check` và `npm test`; FE `npm run test:run -- --maxWorkers=4` và `npm run build`. Review `/services/manage` staff và `/services/orders` own. Test fake/HTTP giữ scope. Production build dùng origin loopback khi chạy local.

Runtime **BLOCKED_ENVIRONMENT**. Owner cấp lab riêng theo [runbook](../phase1/runtime-verification-runbook.md). Kiểm lại 006–008 trước migration. Dùng hai đích clean/upgrade, có đơn PLACED 007 từ trước, chạy 008 và rerun; đối chiếu snapshot, ledger, version 0. Tạo fixture disposable và xác nhận bằng staff test. Gửi cùng version từ hai sessions, verify one state update và one audit; replay và stale. Giữ booking lock cho cancel/checkout cases, thử constraint/audit rollback. Browser real mode kiểm staff/customer, filter, dialog, retry và 360/1280 px. Không ghi DB chung.

Harness hai kết nối yêu cầu NODE_ENV=test, SERVICE_ORDER_MANAGEMENT_PG_ENABLED=true, SERVICE_ORDER_MANAGEMENT_TEST_TARGET (URL lab đúng host/port/role/database, bỏ mật khẩu/query), SERVICE_ORDER_MANAGEMENT_TEST_ORDER_ID (đơn PLACED version 0 đủ điều kiện) và SERVICE_ORDER_MANAGEMENT_TEST_ACTOR_ID (UUID staff test). Chạy `node --env-file=.env.local --test services/booking-service/tests/service-order-management.integration.test.js` từ BE root sau khi owner cấp quyền. Dùng fixture mới cho mỗi lượt và cleanup đúng manifest.
