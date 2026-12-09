# Phase 1 · Runtime verification runbook

**Trạng thái** `BLOCKED_ENVIRONMENT`. Dùng Windows và Node.js/npm trong hai worktree `codex/phase1-gate3`. Nếu nhóm chọn handoff Platform, dùng BE `codex/phase1-gate3-rbac` và FE tích hợp. Ghi SHA baseline, diff cục bộ hoặc commit thực tế trước khi chạy.

## 1. Xác nhận đích và quyền theo từng service

- Owner cấp Neon test branch riêng trên nguồn test hoặc PostgreSQL test riêng. Cần trục **clean** chưa có schema ứng dụng và trục **upgrade** có dữ liệu tổng hợp. H02 upgrade từ Booking 001–003; H12 upgrade từ Booking 001–005. Dùng đích hoặc snapshot độc lập cho hai điểm xuất phát.
- Ghi endpoint, DB, role từng service và quyền migration/seed/mutation/cleanup được cấp. Với Neon dùng endpoint direct và `sslmode=require` theo cấu hình repo. Xác nhận `btree_gist` có sẵn hoặc quyền tạo trong lab.
- BE chỉ dùng `.env.local` riêng cho đúng đích. Điền `IDENTITY_DATABASE_URL`, `BOOKING_DATABASE_URL`, `NOTIFICATION_DATABASE_URL` tường minh, cùng `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `INTERNAL_SERVICE_KEY`, `FRONTEND_ORIGIN=http://127.0.0.1:5173`. Đối chiếu biến môi trường kế thừa để tránh ghi đè file. Tránh fallback `LOCAL_NEON_DATABASE_URL` trong đợt kiểm này.
- Sau khi owner xác nhận địa chỉ, chạy preflight chỉ đọc từ BE root. Đối chiếu cả ba kết quả với thông tin cấp quyền trước khi chạy lệnh ghi. Nếu không khớp, dừng ở bước này.

```powershell
@'
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

for (const [service, variable] of [
  ['identity-service', 'IDENTITY_DATABASE_URL'],
  ['booking-service', 'BOOKING_DATABASE_URL'],
  ['notification-service', 'NOTIFICATION_DATABASE_URL'],
]) {
  const require = createRequire(resolve('services', service, 'package.json'));
  const { Client } = require('pg');
  const connectionString = process.env[variable];
  if (!connectionString) throw new Error('Missing ' + variable);
  let client;
  try {
    const url = new URL(connectionString);
    const allowed = new Set(['sslmode', 'channel_binding']);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        [...url.searchParams.keys()].some((key) => !allowed.has(key))) throw new Error('Invalid connection options');
    client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
    await client.connect();
    const { rows: [target] } = await client.query(
      'SELECT current_database() AS database, session_user AS role, version() AS version'
    );
    console.log({ service, host: url.hostname, ...target });
  } catch (error) {
    throw new Error(service + ' preflight failed (' + (error.code || 'connection') + ')');
  } finally {
    await client?.end();
  }
}
'@ | node --env-file=.env.local --input-type=module -
```

## 2. Migration và fixture

Xác nhận lại các Git refs và ledger theo tên file của từng service. Booking `006_hotel_services.sql` hiện là `TEMPORARY_MIGRATION_VERSION`. Chốt số với owner trước khi áp dụng trong tích hợp chung. Ghi ID/count/status/amount fixture cũ trên trục upgrade trước khi chạy; ledger phải ghi riêng từng schema.

```powershell
node --env-file=.env.local services/identity-service/scripts/migrate.js
node --env-file=.env.local services/booking-service/scripts/migrate.js
node --env-file=.env.local services/notification-service/scripts/migrate.js
```

- **Clean** Xác nhận chain các service và GET catalog rỗng trước seed. Chạy lại runner và đối chiếu ledger.
- **H02 upgrade** Dùng snapshot `e49f53a` trên đích test chỉ có 001–003, giữ fixture booking/payment và dừng tiến trình cũ. Chạy 004–005 trên snapshot H02 để chứng minh chính xác phần nâng cấp trước khi ghép H12.
- **H12 upgrade** Từ đích đã có Booking 001–005, chạy H12 rồi rerun. Kiểm duy nhất migration catalog được thêm và các row room/booking/payment cũ giữ nguyên. Dùng các bước tương ứng trong [H02 quickstart](../001-h02-payment-mock/quickstart.md) và [H12 quickstart](../002-h12-service-catalog/quickstart.md).

Chỉ nạp room seed tổng hợp khi cần tạo booking test. Có thể đăng ký hai tài khoản test qua Identity local sau khi khởi động. Chạy fixture H12 trên đúng lab đã xác minh, với `NODE_ENV=test`, `H12_CATALOG_FIXTURE_ENABLED=true` và `H12_CATALOG_LAB_TARGET` là URL đích Booking chỉ có host/port/database/role. Dùng `H12_CATALOG_FIXTURE_IMAGE_URL` và `H12_CATALOG_FIXTURE_IMAGE_HOST` cho ảnh HTTPS đã được owner duyệt. Đặt host cho cả Booking `SERVICE_CATALOG_IMAGE_HOSTS` và FE `VITE_SERVICE_CATALOG_IMAGE_HOSTS`; nhiều host phân tách dấu phẩy. Mở `/services` trước seed để ghi bằng chứng empty.

```powershell
node --env-file=.env.local services/booking-service/scripts/seed.js
node --env-file=.env.local services/booking-service/scripts/seed-service-catalog-fixtures.js
```

Chạy runner H12 hai lần để xác minh ID/count, chỉ thay đúng hai UUID fixture và giữ các row khác. Nếu chạy harness ở đích sạch, đặt `H12_CATALOG_EXPECT_EMPTY=true` và chạy harness trước CLI seed. Harness nạp fixture sau khi đã xác nhận empty.

## 3. Khởi động ba service và frontend

Tại BE root, chạy `npm run dev:local`. Kiểm `/ready` của Identity 3001, Booking 3002 và Notification 3003 sau khi đối chiếu đích DB. Dùng các cổng trong môi trường Windows được kiểm soát, tránh mở chúng ra mạng ngoài.

FE dùng `.env.local` riêng rồi chạy `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`.

```dotenv
VITE_USE_MOCK_API=false
VITE_IDENTITY_API_URL=http://127.0.0.1:3001
VITE_BOOKING_API_URL=http://127.0.0.1:3002
VITE_NOTIFICATION_API_URL=http://127.0.0.1:3003
VITE_SERVICE_CATALOG_IMAGE_HOSTS=
```

Điền host thật đã duyệt thay dòng rỗng khi kiểm happy path của ảnh. Mở browser riêng cho tài khoản test và thu status, request ID, ID fixture đã che ở mức cần thiết. Giữ JWT, key replay và credential ngoài báo cáo.

## 4. H02 Payment MOCK

Tạo booking mới cho từng kịch bản và một booking của user khác. Trong BE `.env.local`, bật `PAYMENT_MOCK_DEMO_ENABLED=true`, định danh `PAYMENT_MOCK_LAB_TARGET` với đúng host/port/DB/role Booking và đặt `PAYMENT_MOCK_FIXTURES` là JSON mapping booking UUID sang mode. Restart BE sau khi đổi fixture. Dùng booking ngoài mapping để đối chiếu mặc định.

| Kịch bản | Thao tác và bằng chứng |
| --- | --- |
| SUCCESS | Gửi một POST, kiểm `201 SUCCEEDED`, GET cùng ID, đúng booking amount, một hàng và paid_at. Reload và đối chiếu My Bookings. |
| FAILURE | Gửi một POST, kiểm `201 FAILED`, UI hiển thị lỗi nghiệp vụ, GET cùng ID, provider transaction và paid_at rỗng. Replay có `200` và header đúng. |
| FAIL_ONCE | Dùng booking mới, nhận FAILED rồi bấm retry. Ghi hai ID khác nhau và hai key đã che. Đối chiếu một FAILED và một SUCCEEDED, rồi kiểm reload. |
| Unknown sau commit | Dùng transport lab được cấp quyền để chuyển POST tới BE, chứng minh DB đã commit bằng kết nối khác rồi bỏ hoặc thay phản hồi. Với thành công, GET xác nhận paid. Với FAILED hoặc FAILED cũ, giữ key đến khi replay xác nhận; chưa tạo attempt mới. |
| Ownership và hủy | User khác không đọc hoặc tạo payment cho booking fixture. Cùng key khác booking trả lỗi hiện có. Kiểm cả thứ tự cancel trước finalize và finalize trước cancel. |

## 5. Concurrency, stale PENDING và H12

- H02 harness cần `H02_PAYMENT_PG_ENABLED=true` và `H02_PAYMENT_PG_BOOKING_ID` bằng UUID fixture mới chưa có attempt. Harness ghi dữ liệu test. Chuẩn bị fixture mới cho mỗi lượt.
- Dùng các kết nối DB độc lập, giữ chốt sau prepare commit trước finalize. Kiểm same/different key, active row duy nhất và paid row duy nhất. Với lock chờ qua deadline, đối chiếu `clock_timestamp()` sau khi lấy lock. Cho finalize thắng trước mốc ở một lượt riêng. Khi recovery thắng, thả completion cũ sau retry mới và đối chiếu terminal state của cả hai row.
- Với restart, dừng tiến trình test sau commit PENDING, mở lại đúng lab, xác minh GET và key khác chỉ đọc; cùng key trước mốc giữ PENDING, từ mốc 30 giây chuyển FAILED. Với mất key, xác nhận UI không tạo key mới và operator dùng CLI đúng một payment UUID stale trong fixture. Kiểm lại null result cho terminal/UUID ngoài phạm vi chỉ trong lab.
- H12 harness cần `H12_CATALOG_PG_ENABLED=true` cùng guard fixture. Kiểm constraints, giá 0/dương, NULL ảnh, hai trạng thái, trùng tên khác UUID và rerun. `/services` real mode kiểm guest, ảnh hợp lệ và ảnh lỗi, trạng thái, reorder/reload và layout 360/1280 px. Owner thay một fixture đúng nhóm được phép, rồi đối chiếu dữ liệu mới qua reload.

```powershell
node --env-file=.env.local --test services/booking-service/tests/payment-recovery.integration.test.js
node --env-file=.env.local services/booking-service/scripts/recover-mock-payment.js $authorizedPaymentId
node --env-file=.env.local --test services/booking-service/tests/service-catalog.integration.test.js
```

## 6. Cleanup và bàn giao

Dừng Vite và ba service bằng Ctrl+C. Thu status/request ID, ảnh chụp, ledger, ID/count trước-sau và log đã che secret. Gỡ cấu hình demo và hai cờ opt-in khỏi môi trường kiểm. Ưu tiên để owner đóng hoặc loại bỏ test branch riêng sau khi giữ evidence cần thiết. Nếu owner muốn tái sử dụng branch, đối chiếu manifest UUID và chỉ dọn fixture trong đúng transaction được cấp quyền theo thứ tự phụ thuộc. Tránh xóa cả bảng hoặc dùng tài khoản production. Ghi thời điểm cleanup và người xác nhận. Docker build, Render staging và Cloudflare Pages preview do Thạch phối hợp trong đợt tích hợp tương ứng.
