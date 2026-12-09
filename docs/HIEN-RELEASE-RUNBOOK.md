# Hiền Commerce — Chuẩn bị phát hành

Chỉ chuẩn bị local. Chưa có lệnh production nào được chạy trong phiên tích hợp.

## Nguồn và phạm vi

- BE baseline `20cba2499b0f2704f3cd2a0a3ae591d96066ff3c`; nguồn Hiền `ba77a1e324cad618c20064847074085518ffcd8e`.
- FE baseline `c6768be4be6d46dd2236c297960ac4f3a2d4bd89`; nguồn Hiền `5ea463084ed0548664aa61ca60da4cfd30587769`.
- Cả hai dùng branch sẵn có `integration/hien-commerce`; không nhập integration-candidate, branch Thạch, Google Login hay AI.
- Giữ nguyên migration Booking 001–008. Migration Hiền chưa phát hành được đổi 006→009, 007→010, 008→011, 009→012, 010→013, 011→014, 012→015, 013→016, 014→017, theo đúng thứ tự dependency.

## Môi trường QA

- PostgreSQL mới `cloudstay-hien-qa-pg`, loopback 55435, network `cloudstay-hien-qa-net`.
- Docker project `cloudstay-hien-qa`, Identity/Booking/Notification ở 3101/3102/3103; FE real API ở 5175.
- Owner `neondb_owner`; runtime `booking_app`, `identity_app`, `notification_app` không có superuser, CREATEDB, CREATEROLE hoặc REPLICATION. Migration chạy bằng owner; container runtime chỉ chạy server, không tự migrate.
- Cấu hình tổng hợp local nằm ngoài Git tại `D:/rms/cloudstay-work/qa-config.json` và `qa-runtime.env`. Không đưa các tệp đó vào commit hoặc artifact.
- Chạy `node scripts/commerce-integration/local-qa.mjs`, `postgres-harnesses.mjs`, `api-qa.mjs`; không giả lập các biến GitHub-hosted runner để chạy runtime script cũ.
- Local QA giữ fixture sau khi chạy; không reset database. Upgrade fixture có checkpoint để tránh chạy lại phần đã hoàn tất. Dùng instance/cổng QA mới khi cần một lượt fresh hoàn toàn khác.

## Các thay đổi nghiệp vụ phải giữ

- Controllers Commerce dùng RBAC/Identity/session hiện tại; `USER` legacy được normalize sang `CUSTOMER` ở adapter chung.
- `bookings_retain_discount` vẫn bảo vệ total_price, pricing_snapshot, promotion_id, voucher_id, nights, price_per_night, user và ngày ở.
- Chuyển phòng có ưu đãi chỉ qua Operations transaction, đúng booking/target, stay đang CHECKED_IN và phòng cùng hạng. Điều kiện GUC thiếu phải là false, không phải NULL. Cờ transaction được xóa sau UPDATE và tự kết thúc khi rollback/commit.
- Chuyển khác hạng trả `409 ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL`. Không tự tính phụ thu hoặc đổi số tiền khách đã trả. Leader cần chốt chính sách trước khi mở hành vi này.
- Đơn dịch vụ mới và bước tiếp nhận/xử lý bị chặn sau early checkout; replay của yêu cầu cũ vẫn trả đơn cũ. Dùng booking row lock cùng luồng checkout để tránh race.
- Chứng từ hiện phản ánh MOCK room payment/refund; phí dịch vụ còn chưa thu được hiển thị riêng ở billing/revenue. Không coi đó là đã thanh toán dịch vụ.
- Navigation Customer nằm trong AccountLayout; Commerce staff dùng DashboardLayout hiện có, gồm navigation Operations/Admin theo quyền. VI/EN không dùng dữ liệu mock để che lỗi API.

## Migration production: yêu cầu kiểm soát

`scripts/migrate-neon-commerce.mjs` mặc định dry-run; `--apply` cần hostname xác nhận khớp tuyệt đối. Host allowlist:

- `ep-dawn-bonus-b4jhs6ox-pooler.c-6.us-east-2.aws.neon.tech` — Leader xác nhận đã dùng migration Nam.
- `ep-dawn-bonus-b4jhs6ox.c-6.us-east-2.aws.neon.tech` — Leader cung cấp từ suy luận pooled; phải đối chiếu Neon Console trước khi dùng.

Chỉ database `neondb`, owner `neondb_owner`, port 5432 và TLS bắt buộc. Chặn endpoint Miro `ep-blue-lake-azqlt1vk` và mọi host ngoài hai hostname trên; chặn URL host/options overrides.

Runner kiểm tra ledger 001–008, giữ nguyên hàng legacy `003_reviews.sql`, chỉ áp dụng 009–017 còn thiếu theo prefix, advisory lock, timeout, transaction chứa DDL + ledger + grants + verification. Kiểm relation/index/sequence/trigger/constraint và số hàng baseline. Lỗi trước COMMIT rollback cả lô. Không sửa lịch sử cũ hoặc cấp quyền tạo database/schema cho runtime.

### Phương án phát hành

Không mặc định migrate trước rồi tiếp tục để binary cũ xử lý tất cả giao dịch. Trigger mới ảnh hưởng trực tiếp UPDATE booking có ưu đãi; binary Nam cũ chưa thiết lập transaction context cho transfer đó. Hồ sơ kiểm tương thích ghi riêng tại `HIEN-BASELINE-COMPATIBILITY.json`.

1. Ghi nhận SHA/image BE/FE đang chạy; backup/snapshot Neon và thử phương án khôi phục trên bản sao được phép. Xác nhận hostname, database, owner, ledger và runtime role.
2. Lên maintenance window; chặn các write của Booking/Commerce/Operations và tạm đóng FE checkout/service/refund. Chờ transaction đang chạy hoàn tất.
3. Người vận hành được ủy quyền chạy dry-run bằng owner URL từ secret store. Kiểm pending đúng 009–017 và số hàng baseline. Phiên Codex này chưa được phép thực hiện bước này trên production.
4. Sau phê duyệt phát hành riêng, chạy apply trong maintenance; kiểm grants/trigger/ledger, triển khai binary Booking mới và xác nhận health/ready. Không cho binary cũ nhận write Commerce.
5. Triển khai FE mới với real API; kiểm Customer booking/payment/voucher, Receptionist transfer/checkin/checkout, Manager refund/invoice/revenue, notification và session revocation. Mở lại traffic sau khi smoke test đạt.
6. Nếu migration lỗi: giữ write đóng, transaction rollback; đọc ledger thực tế trước khi làm tiếp. Nếu ứng dụng lỗi sau khi đã ghi Commerce: giữ maintenance; không rollback về binary cũ rồi mở write trên booking mới. Ưu tiên fix-forward; chỉ khôi phục snapshot theo phương án Leader duyệt, đối chiếu toàn bộ write phát sinh. Không xóa ledger hoặc sửa migration 001–008.

Các bước push/main/deploy/migration production đều cần ủy quyền phát hành riêng; bản bàn giao hiện tại chưa cho phép thực hiện.

## Giới hạn bằng chứng

API E2E local, Browser E2E local và Cloud E2E là ba loại bằng chứng riêng. Cloud Stage 3.4–5/ADMIN còn thiếu của baseline Nam không được tự động chuyển thành PASS từ kết quả local. Chỉ ghi PASS cho ca đã chạy thực tế; xem các tệp HIEN-*-RESULTS.json và báo cáo bàn giao.
