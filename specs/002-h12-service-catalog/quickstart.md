# Quickstart kiểm chứng — H12 Service Catalog

**Trạng thái** Hướng dẫn cho nhánh phát triển · **Runtime** `BLOCKED_ENVIRONMENT`

## 1. Phát triển trên Windows

Nhánh phát triển theo phê duyệt nội bộ của Hiền dùng BE `c2a1e93` và FE `e2bcef0`. Chạy theo từng repo bằng Node.js/npm trên Windows. Unit và HTTP fake test không cần DB test.

```powershell
# Backend root
npm --prefix services/identity-service ci
npm --prefix services/booking-service ci
npm --prefix services/notification-service ci
npm run check
npm test
git diff --check

# Frontend root
npm ci
npm run test:run
npm run build
git diff --check
```

Các tệp test H12 và fixture runner có trong [tasks](tasks.md). Kết quả mock/fake chỉ dùng cho unit/contract đã chạy.

## 2. PostgreSQL test, migration và fixture

Nhóm cấp hai đích test cho clean/upgrade, endpoint, tên DB, role riêng theo service và quyền ghi. Có thể dùng Neon test branch từ nguồn test cô lập hoặc PostgreSQL test riêng được cấp. Kiểm thông tin thực tế bằng kết nối đọc của đích dự kiến, kiểm ledger và `btree_gist` nếu dùng đường clean. Neon dùng direct TLS theo cấu hình repo. Dùng `.env.local` cục bộ với `*_DATABASE_URL` cho từng service sau khi xác nhận. Mọi mutation chỉ áp dụng trên đích test được cấp. File tạm thời là `006_hotel_services.sql` trong worktree H12. Đối chiếu lại refs, ledger và số migration được nhóm xác nhận trước khi áp dụng trên đích được cấp.

| Trục | Thực hiện sau phê duyệt | Bằng chứng |
| --- | --- | --- |
| Clean · TC-16 | Áp dụng toàn bộ chain của baseline cộng migration H12. Kiểm GET empty trước seed rồi thử constraints. | Ledger đúng theo từng schema. Booking có bảng và constraints của catalog. Trước khi seed, bảng chưa có row. |
| Upgrade · TC-17 | Từ đích test Booking 001–005 với room, booking, payment test, ghi ID/count/price trước. Chạy H12 migration, đối chiếu rồi chạy lại. | Chỉ migration H12 mới được ghi ở Booking ledger, dữ liệu cũ bảo toàn, lần chạy lại skip. |
| Fixture · TC-18 | Chạy runner operator đã duyệt hai lần trên đúng đích. Có ảnh hợp lệ, null/lỗi ảnh, giá 0, giá dương và hai trạng thái. | UUID/count ổn định, row ngoài phạm vi fixture giữ nguyên. Thử guard từ chối cấu hình sai bằng fixture/mock, trên dữ liệu test. |

Runner hiện có gọi ở BE root với file env đã xác nhận. Ví dụ Booking migration sau khi file H12 tồn tại và được duyệt:

```powershell
node --env-file=.env.local services/booking-service/scripts/migrate.js
```

Identity/Notification dùng runner riêng theo ledger baseline cho clean. Sau khi xác nhận quyền, trong `.env.local` đặt `H12_CATALOG_FIXTURE_ENABLED=true`, `NODE_ENV=test` và `H12_CATALOG_LAB_TARGET` bằng host/port/DB/role của Booking lab, bỏ mật khẩu và query string. Dùng `H12_CATALOG_FIXTURE_IMAGE_URL` cho fixture có ảnh và `H12_CATALOG_FIXTURE_IMAGE_HOST` cho hostname đã duyệt. FE dùng cùng host trong `VITE_SERVICE_CATALOG_IMAGE_HOSTS`, phân tách bằng dấu phẩy nếu có nhiều host.

```powershell
node --env-file=.env.local services/booking-service/scripts/seed-service-catalog-fixtures.js
node --env-file=.env.local --test services/booking-service/tests/service-catalog.integration.test.js
```

Harness cần `H12_CATALOG_PG_ENABLED=true`. Trên trục sạch, chạy harness với `H12_CATALOG_EXPECT_EMPTY=true` trước CLI seed để kiểm danh mục rỗng. Sau kiểm empty, harness sẽ nạp fixture qua guard. Giữ secret và URL kết nối đầy đủ ngoài log/evidence.

## 3. Browser real mode và cloud verification

Từ BE root, `npm run dev:local` đọc `.env.local`, chỉ khởi động services Node `3001/3002/3003`. FE dùng `.env.local` với `VITE_USE_MOCK_API=false` và ba `VITE_*_API_URL` trỏ backend test local. Vite có thể chạy `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`; `FRONTEND_ORIGIN` khớp. Kiểm `/ready` của các service sau khi đã xác nhận DB test. Chạy TC-19/TC-20 qua `/services`, kiểm request tới BE thật, chi tiết từng thẻ, ảnh fallback, trạng thái, retry, 360 px/1280 px và bàn phím. Đối chiếu HTTP/PG và ghi SHA, ledger, request ID, browser evidence đã che thông tin nhạy cảm.

Thạch xác minh Dockerfile build/CI và smoke Render staging, Cloudflare Pages preview khi được cấp quyền. Ghi bằng chứng deployment riêng với bằng chứng PostgreSQL/Browser. H02 chỉ chạy regression phù hợp nếu cập nhật baseline chung, giữ contract và quyền đã được duyệt. [Test matrix](test-matrix.md)
