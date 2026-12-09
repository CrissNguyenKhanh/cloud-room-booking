# Quickstart H02 — Windows, PostgreSQL test và xác minh triển khai

**Trạng thái** Hướng dẫn cho nhánh phát triển · **Bằng chứng runtime** `BLOCKED_ENVIRONMENT` · **Phạm vi** Unit/build trên Windows và quy trình tích hợp sau khi nhóm duyệt đích test

## 1. Local development bằng Node.js/npm — Hiền

Nhánh phát triển theo phê duyệt nội bộ của Hiền dùng BE `c2a1e93` và FE `e2bcef0`. BE hỗ trợ Node ≥22 và dùng Node 24 trong CI/image. FE pin `22.16.0` cho Pages, đã kiểm thử trên Node 24. Chạy `node --version` và `npm --version` để ghi runtime dùng thực tế. Các lệnh dưới đây dùng PowerShell từ thư mục repo tương ứng.

**Backend**

```powershell
npm --prefix services/identity-service ci
npm --prefix services/booking-service ci
npm --prefix services/notification-service ci
npm run check
npm test
```

**Frontend**

```powershell
npm ci
npm run test:run
npm run build
```

Unit, test dùng fake/mocked HTTP và build chạy được khi chưa có DB. Chạy thêm `git diff --check` ở từng repo. Harness PostgreSQL của H02 chỉ được bật khi có đích test đã xác nhận. Nếu cần xem UI offline, đặt `VITE_USE_MOCK_API=true` trong `.env.local` của FE rồi chạy `npm run dev`. `.env.example` tại FE `e2bcef0` chứa URL Render, nên khi chạy local hãy tạo `.env.local` với cấu hình tương ứng. Kết quả mock UI là bằng chứng phát triển, còn browser E2E dùng real mode theo mục 4.

Nguồn repo: [BE README tại `c2a1e93`](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93/README.md) · [BE local development](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93/docs/local-development.md) · [FE README tại `e2bcef0`](https://github.com/CrissNguyenKhanh/MiroCloudFE/blob/e2bcef0/README.md) · [FE backend integration](https://github.com/CrissNguyenKhanh/MiroCloudFE/blob/e2bcef0/docs/backend-integration.md).

## 2. Cấp đích PostgreSQL integration — nhóm cấp, Hiền/Nam xác minh

Chọn hai đích test tách biệt trên PostgreSQL 17. Ưu tiên hai Neon test branch từ parent test rỗng/dữ liệu tổng hợp, hoặc hai database PostgreSQL test riêng với endpoint và quyền do nhóm cấp. Trục sạch bắt đầu không có bảng hay ledger ứng dụng. Branch schema-only kế thừa schema, nên nếu chứa sẵn migrations thì không dùng làm bằng chứng chạy từ đầu. Trục upgrade dùng dữ liệu khách sạn test sau 001–003. [Neon branching](https://neon.com/docs/introduction/branching)

Trước khi chạy bất kỳ lệnh ghi nào, owner xác nhận branch/endpoint, tên database, từng role, quyền migration/seed/mutation/recovery và dữ liệu fixture được phép. Dùng Neon direct endpoint với `sslmode=require` cho migration và test nhiều session giữ lock. Xác minh đích đã phân giải ở cả ba URL, kiểm tra đọc `current_database()`, `current_user` và phiên bản PostgreSQL, rồi đối chiếu với phê duyệt mà không in URL chứa credential. Xác nhận owner đã cấp quyền trên schema tương ứng và `btree_gist` có sẵn hoặc Booking role được quyền tạo trong DB test. Nếu đích không khớp, dừng mọi bước ghi. Production và DB dùng chung chưa được cấp quyền nằm ngoài phạm vi. [Neon connection methods](https://neon.com/docs/connect/choose-connection#pooled-vs-direct-connections) · [PostgreSQL btree_gist](https://www.postgresql.org/docs/17/btree-gist.html)

## 3. Migration và seed trên đúng đích test

Tại bản sao BE dành cho đúng trục test, dùng mẫu `.env.local.example` để tạo `.env.local` **nếu chưa có**. Điền rõ `IDENTITY_DATABASE_URL`, `BOOKING_DATABASE_URL` và `NOTIFICATION_DATABASE_URL` với role riêng, cùng `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `INTERNAL_SERVICE_KEY` test và `FRONTEND_ORIGIN=http://127.0.0.1:5173`. Dùng `NODE_ENV=development` hoặc `test` khi opt-in demo được duyệt. `.env.local` là file cục bộ được Git bỏ qua. Kiểm tra biến môi trường kế thừa không ghi đè đích test trước khi chạy. Launcher có fallback `LOCAL_NEON_DATABASE_URL`, nhưng migration runner đọc biến `*_DATABASE_URL` riêng. [Launcher BE](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93/scripts/start-local-backend.mjs)

Sau khi đã xác minh đích và quyền ghi, chạy tuần tự từ BE root. `--env-file` nạp `.env.local` cho từng process vì entry point migration/seed không dùng launcher.

```powershell
node --env-file=.env.local services/identity-service/scripts/migrate.js
node --env-file=.env.local services/booking-service/scripts/migrate.js
node --env-file=.env.local services/notification-service/scripts/migrate.js
```

Seed đúng nhu cầu fixture trên đích test. Booking seed có thể upsert room mẫu, nên tạo room/booking kiểm chứng bảo toàn dữ liệu riêng. Identity seed chỉ cần nếu owner yêu cầu tài khoản admin test và đã cấu hình biến seed tương ứng. Khách test có thể đăng ký qua Identity local sau khi migrate.

```powershell
node --env-file=.env.local services/booking-service/scripts/seed.js
```

| Trục | Cách chạy | Bằng chứng cần thu |
| --- | --- | --- |
| Clean · TC-29 | Dùng đích rỗng ở BE candidate, kiểm roles/extension rồi chạy một migration runner cho mỗi service. Kiểm readiness, fixture và chạy lại migration. | Identity 001, Booking 001–005, Notification 001–002 theo ledger từng schema. Rerun skip và smoke xác nhận amount/status trên fixture test. |
| Upgrade · TC-30 | Dùng đích riêng ở `e49f53a`, áp dụng 001–003 cho Booking và tạo booking/payment test. Ghi ID, amount và trạng thái. Dừng tất cả process cũ dùng đích này. Chạy runner ở candidate trên cùng đích đã cấp, với cùng roles. | Booking chỉ áp dụng thêm 004–005, dữ liệu/ID/replay key của fixture bảo toàn, rerun skip. Mốc dữ liệu cũ là mô hình khách sạn sau 003 vì 002 xóa dữ liệu room/slot mô hình cũ. |

## 4. Browser E2E và race — Hiền/Nam

Trong BE root, sau khi migration đích test hoàn tất, chạy `npm run dev:local`. Launcher đọc `.env.local`, chạy ba process Node ở `3001/3002/3003`, cấu hình Booking gọi Identity/Notification qua `localhost` và chỉ khởi động server. Dùng `Ctrl+C` để dừng. Các server BE bind `0.0.0.0` theo baseline, nên giữ cổng trong môi trường Windows được kiểm soát, không mở chúng ra mạng ngoài. Dùng `/ready` qua loopback ở cả ba cổng để kiểm kết nối hoạt động sau khi đã đối chiếu danh tính đích theo mục 2.

Trong FE, dùng `.env.local` sau, restart Vite khi đổi env. Ba biến `VITE_*_API_URL` chỉ chứa origin HTTP. Browser giao tiếp qua service, credential DB chỉ ở BE.

```dotenv
VITE_USE_MOCK_API=false
VITE_IDENTITY_API_URL=http://127.0.0.1:3001
VITE_BOOKING_API_URL=http://127.0.0.1:3002
VITE_NOTIFICATION_API_URL=http://127.0.0.1:3003
```

```powershell
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

- Tạo hai tài khoản test và các booking fixture riêng cho `SUCCESS`, `FAILURE`, `FAIL_ONCE`, cancelled, non-owner và stale/race. Khi cấu hình UUID demo thay đổi, restart launcher với cùng đích test để nạp lại env. Giữ UUID mới cho mỗi lượt reset và tắt Cloudinary trong lab.
- Browser real mode kiểm tra nhãn MOCK, amount, `FAILED → Thử lại thanh toán → SUCCEEDED`, reload và My Bookings. Hai POST tạo attempt dùng hai key. DB có đúng một hàng `FAILED` và một hàng `SUCCEEDED` trên cùng booking. Đối chiếu `X-Request-Id`, replay header và response code qua [contract](contracts/payment-http.md).
- Với lỗi 5xx/timeout sau commit, xác nhận row đã commit trước khi transport test bỏ hoặc thay response. Dùng kết nối DB độc lập và chốt đồng bộ để kiểm transaction, race recovery/finalize, restart và late completion. Khi mất key, chỉ operator Booking có quyền trên đúng đích test và fixture mới dùng lệnh T008. Chỉ thu dữ liệu đã che token/key. [Test matrix](test-matrix.md)

### Bật cấu hình demo và chạy harness trên lab được cấp

Trong file BE `.env.local`, dùng `PAYMENT_MOCK_DEMO_ENABLED=true`, `PAYMENT_MOCK_LAB_TARGET` là URL PostgreSQL chứa đúng host/port/database/role của Booking lab, bỏ mật khẩu và query string. `PAYMENT_MOCK_FIXTURES` là JSON theo booking UUID thật và mode `SUCCESS`, `FAILURE` hoặc `FAIL_ONCE`. Để chạy harness, bật `H02_PAYMENT_PG_ENABLED=true` và đặt `H02_PAYMENT_PG_BOOKING_ID` thành UUID fixture mới chưa có attempt. Mỗi lần chạy cần fixture mới.

```powershell
node --env-file=.env.local --test services/booking-service/tests/payment-recovery.integration.test.js
node --env-file=.env.local services/booking-service/scripts/recover-mock-payment.js $authorizedPaymentId
```

Lệnh recovery xác nhận đích lab và chỉ xử lý payment UUID do operator cung cấp. Điều kiện cấp quyền và các case migration/browser tiếp tục theo mục 2–4.

## 5. Docker build và cloud deployment — Thạch, Hiền phối hợp

- Thạch kiểm Dockerfile từng service và build trên CI/máy có Docker. Compose là phương án test tùy chọn. Kiểm tra đích env trước khi start image vì CMD của BE candidate chạy migration và có thể seed lúc khởi động.
- Khi nhóm cấp staging/preview, Thạch xác nhận ba Render service đúng SHA, target DB test, `/health` và `/ready`. Cloudflare Pages dùng `npm run build` → `dist`. Kiểm SPA deep link, ba HTTP origin, REST CORS và Notification WebSocket theo đúng Pages preview origin. Runbook FE từng ghi nhận lệch origin Cloudflare/Render, nên kiểm tra cấu hình thực tế ở staging khi được cấp quyền.
- Ghi kết quả Docker build và preview tách khỏi bằng chứng local unit/FE build và PostgreSQL/browser E2E. Chỉ smoke có ghi dữ liệu ở đích test riêng đã được cấp. [BE cloud deployment](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93/docs/cloud-deployment.md) · [FE Cloudflare runbook](https://github.com/CrissNguyenKhanh/MiroCloudFE/blob/e2bcef0/docs/cloudflare-pages.md) · [Cloudflare Pages build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)
