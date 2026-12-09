# Quickstart · 003 Service Ordering

## Windows cục bộ

BE root `npm run check`, `npm test`; FE root `npm run test:run -- --maxWorkers=4`, `npm run build`. Unit/HTTP fake không cần DB. Bộ regression gồm H02/H12. FE mock hiển thị catalog unavailable theo Phase 1, không tạo đơn giả.

## Lab đã được cấp quyền

1. Xác minh đích Neon/PostgreSQL test dành riêng theo [runbook Phase 1](../phase1/runtime-verification-runbook.md). Chốt lại version 006/007 và ledger trước test tích hợp. Dùng biến service cụ thể, không dùng DB chung.
2. Áp migration 001–006 đã phối hợp và 007 theo trục clean/upgrade. Xác minh ledger rerun, booking/payment/cùng totals không đổi. Tạo booking và dịch vụ tổng hợp dành riêng; giữ ít nhất một AVAILABLE.
3. BE `npm run dev:local`, FE real mode với origin 3001/3002/3003 qua loopback. Mở catalog → chọn booking → nhập qty → xác nhận → reload trang kết quả. Đổi giá/availability của đúng fixture theo quyền và đối chiếu snapshot hoặc 409. Thử hai người dùng riêng và staff ngoài quyền. Kiểm 360/1280 px.
4. Kiểm nhiều kết nối: same key, khác payload và retry sau đổi giá; giữ booking lock cho cancel thắng rồi thử thứ tự ngược; giữ service update trước POST để đối chiếu giá/status mới. Ghi request ID, count và snapshot, bỏ token/key khỏi evidence. Dọn chỉ fixture đã cấp quyền hoặc owner đóng lab riêng.

Các bước PostgreSQL và browser real mode `BLOCKED_ENVIRONMENT`. Node harness là opt-in, không khởi động DB khi chạy regression thường.

Sau khi owner xác nhận hai UUID fixture và đích tách biệt, đặt `NODE_ENV=test`, `SERVICE_ORDER_PG_ENABLED=true`, `SERVICE_ORDER_TEST_TARGET` (URL Booking của lab chỉ có host/port/DB/role, bỏ mật khẩu/query), `SERVICE_ORDER_TEST_BOOKING_ID` và `SERVICE_ORDER_TEST_SERVICE_ID`. Harness kiểm lại đích và role trước khi tạo đơn test. Dùng booking CONFIRMED trước checkout và dịch vụ AVAILABLE. Harness để lại một đơn tổng hợp trên đúng lab phục vụ kiểm chứng; cleanup theo manifest fixture và quyền owner.

```powershell
node --env-file=.env.local --test services/booking-service/tests/service-orders.integration.test.js
```
