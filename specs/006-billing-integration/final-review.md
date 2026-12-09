# Final Review · 006 Billing Integration

**Owner** Hiền · **Phạm vi** phát triển nội bộ · **Release CloudStay** `NOT READY`.

## Baseline và triển khai

- Backend 006 phát triển từ runtime closure `0d1373e69616e0a35eee5c8f85715b342508d757`, có checkpoint 005 và change record H12-CR-01. Frontend 006 phát triển từ `af5e9289a0b480a57b647d3394e7cdc7028c7ec2`.
- `codex/006-billing-integration` được push riêng ở hai repo. Source BE `e3b552c390a9bdab13e773745c6f0b53b032117f`, tree `f8cf552ac519d51a21efa2e1ecf3c099a62db3d0`. Source FE `fb1ca87509fae0190b7d84086b6a65854b65d4df`, tree `25ff1306d8a4fd87f6c0fe82dcf51379a6a68d2b`.
- Hai endpoint GET thuộc Booking Service Commerce. Summary là projection đọc nhất quán từ Booking, payment H02 và snapshot service_orders. Dùng VND nguyên, từ chối tràn và payment success mâu thuẫn, giữ read-only qua retry/reload. Không có schema mới.
- Quyết định phát triển dùng COMPLETED kế toán vào phí dịch vụ, giữ giá 0. H02 SUCCEEDED ghi nhận tiền phòng với amount gốc. Phí dịch vụ là nghĩa vụ chưa thu. Booking hủy giữ giá phòng tham chiếu và chi phí dịch vụ đã hoàn thành. Nhóm cần xác nhận cách áp dụng giả định hủy tại checkout.
- Khách mở summary trong Booking Result từ My Bookings. Staff xem từ chi tiết xử lý đơn hoặc trang booking quản trị. Các UI dùng loading, lỗi, retry và định dạng tiền hiện có. [Spec](spec.md) · [Plan](plan.md) · [HTTP contract](contracts/billing-http.md) · [Traceability](test-matrix.md)

## Kiểm thử cục bộ

| Phép kiểm | Kết quả |
| --- | --- |
| Node/npm trên Windows, BE syntax | PASS |
| BE full npm test | 158 PASS, 0 FAIL, 5 PostgreSQL opt-in skip trong lệnh mặc định |
| FE Vitest | 200/200 PASS, 40 tệp |
| Vite production build real mode | PASS. Main chunk 500,91 kB còn cảnh báo mặc định Vite. UI billing tải theo chunk riêng. |

## Runtime acceptance

**52 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** Regression 001–005 đạt 44/44 sau H12-CR-01. Billing 006 đạt 8/8. PostgreSQL 17 chạy cùng ba service trong lab riêng `commerce_clean` và `commerce_upgrade`. Clean/upgrade/rerun và 5 harness PostgreSQL opt-in của 001–005 đều PASS. Syntax, regression BE/FE và real-mode production build PASS trên runner.

Mọi hàng dưới đây thuộc run `47666788554`, BE runtime `b12bf2eb330a347a0e0db7ea5b9f4ab106c59e4b`, FE `fb1ca87509fae0190b7d84086b6a65854b65d4df`. Artifact chứa ma trận 52 case, log và ảnh Chromium. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47666788554) · [Artifact 15993764895](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47666788554/artifacts/15993764895) · [H12 closure 44/44](../005-service-administration/runtime-acceptance.md)

| Case | Kết quả | Bằng chứng |
| --- | --- | --- |
| 006/TC-01 | PASS | empty, free and cancelled room summaries with real committed orders |
| 006/TC-02 | PASS | room payment history, exact service snapshots and completed-only selection |
| 006/TC-03 | PASS | VND overflow is rejected and client totals do not alter the summary |
| 006/TC-04 | PASS | live ownership, guest, invalid UUID and indistinguishable 404 responses |
| 006/TC-05 | PASS | role-restricted live staff reads and no billing write API |
| 006/TC-06 | PASS | repeat reads across concurrent completion observe one snapshot and append no charge |
| 006/TC-07 | PASS | customer and staff read billing with true room payment, retry, reload and service snapshot |
| 006/TC-08 | PASS | 44 prior runtime cases, BE syntax and full suites, FE full suite and production build |

Browser có booking phòng 100.000 VND và một đơn COMPLETED 120.000 VND. Sau H02 MOCK SUCCESS, tổng 220.000 VND, đã trả 100.000 VND, còn 120.000 VND. Reload và retry sau HTTP 500 giữ đúng số liệu và đúng một payment trong DB. Staff thấy cùng tổng ở 360 px và 1280 px.

## Findings và phối hợp

- **MEDIUM · Thiếu contract tất toán phụ phí và Hotel Operations checkout.** Đã giới hạn 006 ở summary read-only và nghĩa vụ chưa thu để giữ chính xác giao dịch H02. Namespace và contract dùng chung cần phối hợp với Nam/Platform trước tích hợp.
- **MEDIUM · Provisioning staff.** Lab browser dùng ADMIN do Identity checkpoint cấp. HTTP PostgreSQL lab dùng JWT test cho RECEPTIONIST/MANAGER/ADMIN, chặn role ngoài quyền. Tích hợp provisioning và shared RBAC còn mở.
- **LOW · Kích thước bundle.** Vite build thành công với cảnh báo trên. Tách lazy component/route cho Billing 006, giữ cấu hình build hiện tại.
- **Lab retry.** Run `47666490852` đạt 44/44 regression và 7/8 Billing. TC-07 dừng vì phép tạo lỗi transport bị đọc lại đồng thời khi payment panel phục hồi sau reload. Bản chạy lại đợi payment ổn định và lấy lỗi HTTP 500 thật từ PostgreSQL lab, khôi phục bảng trước retry. [Run đầu](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47666490852)
- Migration 006–009 vẫn `TEMPORARY_MIGRATION_VERSION`. Cloud verification phối hợp với Thạch. Milestone 007 giữ nguyên phạm vi roadmap.
