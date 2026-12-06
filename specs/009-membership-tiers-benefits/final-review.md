# Final Review · Membership Tiers & Benefits 009

**Owner** Hiền. **Nghiệm thu phát triển nội bộ** PASS. **Tích hợp và phát hành CloudStay** đang chờ phối hợp.

## Baseline và source

| Repo | Baseline 008 | Source 009 đã chạy | Git tree đã chạy |
| --- | --- | --- | --- |
| BE | `efb9775aabc215ecb6d15c2bc6e52c4a52833bc9` | `f3a15a43cb99fa240a147043bf4c810af40e13ff` | `64524fa4a0c98cbee0ad71e87a182dff1a168d35` |
| FE | `751dd203c21d806636de933ce5c0cd67e8022b4b` | `7752aaedb4ce219236d25e03ec4e4a80195a0ccc` | `62dd7d89317143b769310a1ec4242a558581dd40` |
| Lab | `f21063913b1c1e6cf17255f788b51df2f9656467` | `d7579e8772a76dbc7ec6edbe05fc8bf0e92982bf` | `7f6ad0e79ae6344721c393754b738e1ae48d0649` |

BE và FE dùng `codex/009-membership-tiers-benefits`. Lab dùng `test/commerce-runtime-verification`. [BE source](https://github.com/CrissNguyenKhanh/cloud-room-booking/commit/f3a15a43cb99fa240a147043bf4c810af40e13ff) · [FE source](https://github.com/CrissNguyenKhanh/MiroCloudFE/commit/7752aaedb4ce219236d25e03ec4e4a80195a0ccc) · [Lab source](https://github.com/CrissNguyenKhanh/cloud-room-booking/commit/d7579e8772a76dbc7ec6edbe05fc8bf0e92982bf)

## Review thiết kế và implementation

- `TIER_INTERNAL_V1` dùng ngưỡng bao gồm mốc Standard 0, Silver 100, Gold 300, Platinum 600. Booking Service tính hạng khi đọc, theo ngưỡng cao nhất đạt được. Tiến độ dùng số nguyên basis points trên khoảng hiện tại đến hạng kế tiếp. Tại Platinum, hạng và ngưỡng tiếp theo là `null` và tiến độ là 100%.
- Qualifying points là đại lượng riêng dùng xét hạng, hiện bằng tổng `EARN` đủ điều kiện từ ledger. Điểm khả dụng, tổng điểm đã tích, điểm xét hạng, trạng thái Membership và phân trang được đọc trong cùng một PostgreSQL statement. Tổng trả dưới dạng chuỗi thập phân. So sánh và chia bằng BigInt. Reversal sẽ cần quy tắc riêng khi Refunds được duyệt.
- Phiên bản 009 tái sử dụng schema Booking, ledger append-only và payment snapshots hiện có. Derived tier không cần migration. Hạng và quyền lợi chỉ đọc. Existing payment finalization và Loyalty accrual giữ nguyên.
- Thẻ thành viên và theo dõi điểm có sẵn. Hướng dẫn chuẩn bị kỳ nghỉ được gắn nhãn dự kiến. Ưu đãi, voucher và trả phòng muộn chỉ hiển thị trạng thái phụ thuộc Promotions, Vouchers hoặc Hotel Operations. `INACTIVE` giữ hạng, điểm và lịch sử với quyền lợi tạm ngưng. Reactivation dùng cùng Membership ID.
- Hai route Loyalty own và staff thêm opt-in `include_tier=true`. Query mặc định giữ shape 008. Route own dùng JWT subject, giữ legacy USER và ADMIN fallback. Route staff dùng quyền `membership.manage` của MANAGER/ADMIN. Giữ `Cache-Control: no-store`, error envelope và `X-Request-Id`.
- Giao diện Membership dùng màu và icon theo hạng, hiển thị tiến độ, số điểm còn thiếu, quyền lợi, bảng so sánh và lịch sử. Staff đọc cùng policy ở Membership Detail. Thay đổi Membership version làm mới snapshot cho pause và reactivation.
- 6 FR, 9 AC, 7 task, 6 test case. [Spec](spec.md) · [Data model](data-model.md) · [API](contracts/tiers-http.md) · [Traceability](test-matrix.md)

## Local verification

| Phép kiểm | Kết quả |
| --- | --- |
| Windows Node.js/npm · BE syntax và full suite | PASS. 166 test PASS gồm 9 Identity, 107 Booking và 50 Notification. Năm harness PostgreSQL opt-in chạy riêng trong lab. |
| FE full Vitest | 210/210 PASS, 44 tệp. |
| Vite production build | PASS. Main chunk 506,15 kB còn cảnh báo kích thước. Giao diện Membership dùng lazy routes. |
| Git diff và phạm vi | `git diff --check` PASS. Diff không chứa migration, PaymentService, BookingRepository, Identity, Notification hoặc thay đổi cấu hình Backend CI gốc. |

## PostgreSQL và Chromium

**78 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** PostgreSQL 17 cô lập và Chromium real mode dùng ba service thật cùng chính xác FE SHA trong bảng trên. 72/72 case cũ gồm H02 24, H12 8, 003 4, 004 4, 005 4, 006 8, 007 9 và 008 11. Các kiểm tra hồi quy gồm migration clean, upgrade 010→011, rerun an toàn và giữ dữ liệu Commerce.

| Case | Kết quả | Bằng chứng |
| --- | --- | --- |
| 009/TC-01 | PASS | Biên hạng và tổng vượt JavaScript safe integer từ payment và ledger thật. |
| 009/TC-02 | PASS | Hạng, điểm và lịch sử đổi cùng nhau sau commit. Replay, FAILED và pause giữ đúng dữ liệu. |
| 009/TC-03 | PASS | Own/staff permissions, legacy role, no-store và shape 008 tương thích. |
| 009/TC-04 | PASS | Customer từ Standard lên Platinum bằng room payment thật. Kiểm reload, replay, FAILED, pause, reactivation và lịch sử. |
| 009/TC-05 | PASS | Admin đọc policy và quyền lợi, retry sau lỗi PostgreSQL, layout 360 và 1280 px. |
| 009/TC-06 | PASS | 72 case trước, full suites, syntax và production build. |

Workflow `47675163785`, job `146163154503`, artifact `15998478319` có ma trận, log, ảnh browser. SHA-256 artifact `95abdc43cafc82da302e5c986a63349d6143672b41e0ffea78bf820bcf60df1b`. GitHub công bố hết hạn lúc 23:49 ngày 09/12/2026 (UTC+7). Backend CI gốc trên cùng runtime SHA cũng PASS. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47675163785) · [Job](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47675163785/job/146163154503) · [Artifact](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47675163785/artifacts/15998478319) · [Backend CI](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47675163805)

## Findings và phối hợp tích hợp

- Đã xử lý nguy cơ UI giữ eligibility cũ bằng cách tải lại Loyalty theo Membership version. Test browser xác nhận pause và reactivation giữ hạng và lịch sử cùng trạng thái quyền lợi chính xác.
- Cảnh báo kích thước bundle còn mở. Browser đã chạy với Customer legacy USER và ADMIN. MANAGER có bằng chứng ở HTTP với JWT lab và còn phụ thuộc provisioning nhóm để kiểm browser.
- Ngưỡng, quy tắc qualifying và quyền lợi là policy phát triển nội bộ. Chính sách chính thức, các quyền lợi phụ thuộc module, RBAC/provisioning chung, migration tạm 006–011, checkout/settlement và Docker/cloud verification vẫn cần nhóm phối hợp. Milestone 010 Refunds giữ PROPOSED. [Roadmap](../../docs/commerce-membership-roadmap.md)
