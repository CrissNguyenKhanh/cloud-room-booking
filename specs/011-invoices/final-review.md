# Final review · Invoices 011

**Owner** Hiền. **Nghiệm thu nội bộ** PASS. **Tích hợp chung** chờ Platform, Booking và Hotel Operations.

## Checkpoint

| Repo | Baseline 010 | Commit đã chạy | Git tree |
| --- | --- | --- | --- |
| Backend | `47c7b070beb4fd73f6de12ffb667a67e4f500c17` | `fba75bf4afedfd3fe4b2c8cdff6cffb9834e27e1` | `4eab79a757272acb48e5c1c18a61920e36f26386` |
| Frontend | `0d17312ac0fe25c0418ec92bc24c8d68fdfb1daf` | `6d0b97b02dacbc28fbac9f9e95365d1ba824c38b` | `b8ed9f03b5fbbbc6bae18e76fe12bb7c5ebb9b41` |
| Lab | `f23eb5334f9ccb78349d1265b96588a16394d8c3` | `bb76821587cbf5d0139edf56c7dc627ea8878b9e` | `bccd3625d289acf968c73ed84014d1a98c2938fc` |

Hai nhánh source `codex/011-invoices`; GitHub Actions `test/commerce-runtime-verification` kiểm cây Booking Service trước khi chạy và checkout FE theo SHA.

## Policy, thiết kế và tài chính

- Staff MANAGER/ADMIN chủ động phát hành một `ROOM_PAYMENT` cho payment tiền phòng MOCK/VND SUCCEEDED. PENDING/FAILED bị từ chối. Chứng từ nội bộ nằm trong Booking Service.
- Migration tạm `013_invoices.sql` lưu chứng từ append-only. PostgreSQL cấp mã `CS-MOCK-n` theo sequence, unique theo mã và nguồn. Sequence có thể bỏ số khi rollback. Natural idempotency theo payment UUID, POST 201 lần đầu và 200 replay trả cùng bản gốc. GET chỉ đọc.
- Snapshot tiền nguyên VND dùng BIGINT và decimal string. Nguồn tiền/ngày giao dịch là payment.paid_at hoặc refund.completed_at. Mã booking và ngày ở chụp lúc lập bản gốc. `issued_at` là lúc phát hành. Adjustment giữ provenance actor từ refund.
- Booking → Payment là thứ tự khóa của hai writer. Refund sau issuance chèn adjustment trong cùng transaction với refund, reversal, cancel và outbox. Refund trước issuance chèn bản gốc và adjustment cùng transaction. Trigger kiểm đúng nguồn, snapshot và quan hệ tham chiếu. Lỗi ghi adjustment rollback thao tác đang chạy. Payment gốc và Loyalty giữ contract 010, booking và phí dịch vụ giữ snapshot cũ.
- API own theo JWT subject gồm legacy USER, staff read theo payments.read, mutation theo payments.manage. Giữ no-store, error envelope và X-Request-Id. API ẩn actor nội bộ và không yêu cầu key client vì intent chỉ là payment UUID. [Contract](contracts/invoices-http.md)
- UI customer có danh sách, chi tiết, liên kết My Bookings và Booking Result, adjustment/booking/billing. UI staff có lọc, xem trước, xác nhận và đối chiếu khi mất phản hồi. In dùng window.print() và chức năng lưu PDF của trình duyệt. Print CSS ẩn menu/nút và phần đối chiếu hiện tại, giữ mã nguồn refund trên bản điều chỉnh. [Traceability](test-matrix.md)

## Kiểm thử cục bộ

- Windows Node.js/npm · BE syntax và full suite PASS, 171 test PASS và 5 opt-in PostgreSQL chạy riêng trong lab.
- Vitest 216/216 trong 47 tệp và Vite production build PASS. Main chunk CI 513,26 kB còn cảnh báo kích thước. Routes chứng từ tải lazy.

## PostgreSQL, Chromium và hồi quy

**92 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** 85/85 hồi quy 001–010 và 7/7 Invoices trên PostgreSQL 17, Identity/Booking/Notification và Chromium real mode 360/1280. Kiểm print media ẩn menu/nút và xuất PDF A4 một trang.

| Case | Kết quả | Kiểm chứng |
| --- | --- | --- |
| 011/TC-01 | PASS | Unique, hai yêu cầu đồng thời, replay, số VND vượt giới hạn JS và append-only. |
| 011/TC-02 | PASS | Issue→refund và refund→issue, một adjustment, một reversal, net = 0. |
| 011/TC-03 | PASS | Issue/refund race và rollback cả hai hướng khi adjustment lỗi. |
| 011/TC-04 | PASS | JWT/legacy/ownership, staff phân quyền, strict payload, GET không phát hành. |
| 011/TC-05 | PASS | Customer đặt và thanh toán, staff issue/retry, điều chỉnh sau refund, Billing/Loyalty, Chromium 360/1280, giá VND trên một dòng, print và PDF A4 một trang. |
| 011/TC-06 | PASS | Clean 001–013, upgrade 012→013 giữ refund/ledger/Billing/tier và rerun, không backfill. |
| 011/TC-07 | PASS | 85 ca cũ, full suite, syntax và Vite production bundle. |

Run `47685748538`, job `146196755708`. Artifact gọn `16002314619` gồm matrix và bốn ảnh fixture, SHA-256 `b534dbe331b9e32d0ff00d3460166886f20511abbf9817eb2b271793b7e0e447`, hết hạn 01:33 ngày 06/01/2027 (UTC+7). Artifact đầy đủ `16002379405` có SHA-256 `39a363768970033a9ad522e3f9e7bd4eb657969a9bf0a86b96e54c0425637b3d`. Bộ matrix, tóm tắt, ảnh và checksum được lưu cục bộ theo allowlist. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47685748538) · [Artifact gọn](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47685748538/artifacts/16002314619) · [Artifact đầy đủ](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47685748538/artifacts/16002379405)

## Findings và phối hợp tích hợp

- Lượt đầu PostgreSQL và 85 ca hồi quy đạt. Browser mới dừng khi locator chưa chờ kết quả tìm kiếm payment. Đã chờ response đúng payment và giới hạn thao tác trong hàng tương ứng. [Run đầu](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47684647088)
- Đã tách số liệu đối chiếu hiện tại khỏi bản in; chứng từ điều chỉnh giữ mã refund và bản gốc liên quan. Khi rà ảnh 360 px, đã sửa cột tiền bị xuống dòng giữa số và thêm assertion Chromium cho cả 360/1280. Run cuối kiểm đúng SHA giao diện đã rà.
- Browser dùng Customer và ADMIN. MANAGER có bằng chứng ở HTTP JWT lab và còn cần provisioning ở môi trường tích hợp.
- Quyền Invoice, policy chính thức, migration tạm 006–013, checkout/settlement và Docker/cloud vẫn cần phối hợp. Milestone 012 giữ PROPOSED. [Roadmap](../../docs/commerce-membership-roadmap.md)
