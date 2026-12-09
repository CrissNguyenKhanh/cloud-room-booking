# Final review · Refunds 010

**Owner** Hiền. **Nghiệm thu nội bộ** PASS. **Tích hợp chung** chờ Platform, Booking và Hotel Operations.

## Source checkpoint

| Repo | Baseline 009 | Commit chạy 010 | Git tree |
| --- | --- | --- | --- |
| Backend | `d7fd77119d3f6022236bb0eee67400541427f307` | `ceacc5ed1cf1ed40ea2f28aee179c12a017da16d` | `18bc1daaa827a6b92019e17d2d6703479b30d8f3` |
| Frontend | `7752aaedb4ce219236d25e03ec4e4a80195a0ccc` | `0d17312ac0fe25c0418ec92bc24c8d68fdfb1daf` | `afa4fe74f1e4c5d74e8dce2144604dbeef6c57ed` |
| Runtime | `d7579e8772a76dbc7ec6edbe05fc8bf0e92982bf` | `f23eb5334f9ccb78349d1265b96588a16394d8c3` | `8e1f26c95d29ee998c3b5440ed41bbf53edeeb85` |

BE/FE dùng `codex/010-refunds`. Lab dùng `test/commerce-runtime-verification`. Workflow kiểm Booking Service tree trước khi chạy và checkout đúng FE SHA. Backend CI độc lập trên source chạy thành công. [BE CI](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47679685961)

## Policy và review

- 010 hoàn toàn phần MOCK VND từ payment gốc SUCCEEDED. Booking CONFIRMED được hủy khi còn đủ 24 giờ trước 14:00 ngày nhận phòng (giờ Việt Nam), chưa có stay và toàn bộ đơn dịch vụ đã hủy hoặc booking chưa có đơn. Billing giữ dữ liệu lịch sử. Chính sách chính thức còn PROPOSED.
- 012 là TEMPORARY_MIGRATION_VERSION và thuộc Booking Service. Refund UUID, payment, amount/currency/provider/status, actor, reason, key và timestamps append-only. FK nội bộ đối chiếu snapshot SUCCEEDED, unique theo payment và actor/key. Deferred constraint kiểm booking đã hủy.
- Transaction khóa Booking → Payment → Membership nếu có EARN → ledger. Service Orders khóa booking cha trước order. Refund, REVERSAL, cancel và outbox BOOKING_CANCELLED cùng transaction. Dispatch dùng logic sau commit hiện có. Route hủy thường giữ PAID_BOOKING_CANNOT_CANCEL. Booking đã hủy từ chối payment mới.
- Replay cùng actor/key/payment/lý do trả cùng kết quả 200 trước eligibility. Dùng lại key khác nội dung trả 409. FE giữ intent trong sessionStorage để đối chiếu hoặc gửi lại sau reload.
- REVERSAL nối đúng EARN và refund, sao chép snapshot và ghi âm đủ điểm đã tích kể cả INACTIVE. Payment không có EARN thì không phát sinh reversal. Balance là tổng signed, lifetime giữ EARN, qualifying gồm EARN và REVERSAL. Tier dẫn xuất có thể giảm. PostgreSQL và ứng dụng xử lý số điểm/giá trị refund chính xác; Billing giữ giới hạn số nguyên an toàn hiện có.
- Billing đọc booking/payment/refund/dịch vụ trong cùng snapshot. `paid_amount` là net. Booking hủy hoàn đủ có gross = refunded, charged/net/due tiền phòng bằng 0. Giá lúc đặt, payment SUCCEEDED và snapshot dịch vụ giữ nguyên.
- API `/api/v1/refunds` tách own, staff read và execute. USER/CUSTOMER đọc own, ADMIN có fallback own. RECEPTIONIST/MANAGER/ADMIN đọc staff, MANAGER/ADMIN được thực thi và xem audit actor/lý do. Owner scope là JWT subject, ẩn key, giữ no-store/error envelope/X-Request-Id. [API](contracts/refunds-http.md)
- Giao diện staff có lọc, dialog nhập lý do, lịch sử và khôi phục từ mất phản hồi. Giao diện khách hiển thị khoản hoàn MOCK, booking đã hủy, thu/hoàn/thực thu, signed Loyalty history và tier sau refund. [FR–AC–Task–Test](test-matrix.md)

## Kiểm thử cục bộ

| Phép kiểm | Kết quả |
| --- | --- |
| Windows Node.js/npm · backend syntax và full suite | PASS. 169 test PASS, 5 opt-in PostgreSQL chạy riêng trong lab. |
| Windows · Vitest | 214/214 PASS trong 46 tệp. |
| Production frontend build | PASS. Main chunk 509,46 kB trên Windows và 509,52 kB trong lab còn cảnh báo Vite, màn hình hoàn tiền là lazy route. |

## Bằng chứng PostgreSQL và Chromium

**85 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** PostgreSQL 17 cô lập, Identity/Booking/Notification thật và Chromium 360/1280 trên bundle production. 78/78 hồi quy của 001–009 và 7/7 Refunds.

| Case | Kết quả | Phạm vi |
| --- | --- | --- |
| 010/TC-01 | PASS | Full refund, replay, cạnh tranh hai key và giữ chính xác một cancellation/outbox. |
| 010/TC-02 | PASS | Eligibility, chờ khóa Booking, service-order/cancel race, rollback và retry khi ledger lỗi. |
| 010/TC-03 | PASS | EARN snapshot, reversal âm đúng một lần kể cả INACTIVE, lifetime giữ nguyên và xuống hạng. |
| 010/TC-04 | PASS | RBAC/ownership, audit riêng, constraints tiền và gross/refunded/net. |
| 010/TC-05 | PASS | Customer/Admin real mode, mất phản hồi, reload, same key, Billing và tier ở 360/1280 px. |
| 010/TC-06 | PASS | Clean 001–012, nâng 011→012 có EARN thật, giữ dữ liệu đầu vào Billing và tier, rerun an toàn. |
| 010/TC-07 | PASS | 78 runtime case trước, full suites, syntax và real production build. |

Run `47681075327`, job `146182004177`. Artifact đầy đủ `16000798750` có matrix, log và ảnh. SHA-256 `650a14602a40e9e08d457a13531790f9350d58f4637970b4f387eca223759bdb`. Artifact gọn `16000848656` chứa matrix và ba ảnh fixture, SHA-256 `88e4fc679eaf7c8ecaaaf62808d625371dade4ec8ad8c356fd7538a767de6d85`, hết hạn lúc 00:48 ngày 06/01/2027 (UTC+7). Bằng chứng 009 và 010 đã lưu cục bộ theo allowlist; các ZIP gốc được kiểm checksum. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47681075327) · [Job](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47681075327/job/146182004177) · [Artifact đầy đủ](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47681075327/artifacts/16000798750) · [Artifact gọn](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47681075327/artifacts/16000848656) · [Run 009](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47675163785)

## Findings và tích hợp

- Lượt đầu vẫn qua browser và migration. Harness TC-02 mong 200 ở lần hủy đơn đầu tiên, trong khi contract 004 trả 201. Đã sửa assertion và yêu cầu harness quan sát PostgreSQL chờ khóa trước khi trả booking. [Run đầu](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47679845600)
- Đã tách NODE_ENV=production riêng cho bước Vite build để Chromium kiểm bundle production trong lab vẫn dùng NODE_ENV=test cho fixture PostgreSQL. Vòng rà ảnh đã sửa nhãn thanh toán gốc và thực thu ở Booking Result, rồi chạy lại trên đúng FE SHA cuối.
- Kiểm nội bộ với PostgreSQL 17 cô lập và tài khoản giả lập. Browser dùng Customer và ADMIN. MANAGER có bằng chứng HTTP bằng JWT lab và còn chờ provisioning Platform trong browser.
- Các điều kiện tích hợp còn mở gồm policy refund/cửa sổ hủy, version migration 006–012, quan hệ khóa check-in và checkout/settlement với Hotel Operations, quyền MANAGER và xác minh Docker/cloud. 011 Invoices giữ PROPOSED. [Roadmap](../../docs/commerce-membership-roadmap.md)
