# CloudStay — Báo cáo tích hợp Thạch cuối cùng

Ngày kiểm chứng: 2026-12-09. **PASS LOCAL; đã merge vào main local; chưa push/deploy.**

## Git và nguồn đóng góp

| Mốc | Backend | Frontend |
| --- | --- | --- |
| main/origin-main trước tích hợp | `7c10f362391971e1688595c912218b0c12746f7b` | `e016ca5aead0748849f11241b1202f31dc0d0d5f` |
| Thạch mới nhất sau fetch | `7a3db78679352c36f170abb36f2be4b063a5ecd4` | `5a446b3828cce5f6dedcda8ecf8a0bfd0c654757` |
| integration/thach-final cuối cùng | `cf411a3a938600d1658f3a5a14e9ad0b00c66c8e` | `94eb0310d1575715b2094c8ab09e3c45934fa2d9` |
| main local: merge commit chứa code phát hành | `5a7b3dfe16d032bd3eade8a47e4c8642d5a2c133` | `22424776385d6eec5df97731ecfb4c946dc43a6c` |

Hai merge nguồn có đủ hai parent; hai lần nhập main dùng `--no-ff`. Fetch không phát hiện main/source trôi khỏi mốc bàn giao. Các commit tài liệu sau merge không đổi code. HEAD cuối cùng, cả hai integration refs, origin refs và parent được ghi sau khi hoàn tất vào `D:/rms/cloudstay-thach-work/final-git-state.json`; dùng manifest này khi cần SHA HEAD gồm cả tài liệu.

Backup refs `backup/main-before-thach` giữ baseline. Backend giữ nguyên untracked `psql`; Frontend giữ `ui-dialog-hook-review.txt`, `ui-full-review.patch`, `ui-review.patch`. Không reset, force push hoặc dọn dữ liệu.

## Kết quả tích hợp

- Khánh: giữ Identity, session/RBAC, tài khoản/staff/admin, support/live chat, notifications và ngôn ngữ.
- Nam: giữ Operations, check-in/out, stay/transfer, housekeeping, maintenance và lịch sử vận hành.
- Hiền: giữ quote/voucher/pricing snapshot, payment intent, dịch vụ, membership/loyalty, refund/invoice/revenue và giao dịch PostgreSQL.
- Thạch: so sánh tối đa ba phòng + tray, trang so sánh, lịch phòng, similar rooms, checkout ba bước, chi tiết đơn và đổi lịch. Manager được quản lý phòng/media theo permission + role; tiện nghi được chuẩn hóa và tổng hợp từ equipment hiện có, không thêm schema.
- Hợp nhất BE ở controller/repository/routes/service: giữ các route Commerce và Operations, ghép route mới, giữ row locks, exclusion constraint, policy thanh toán/discount và error envelope.
- Hợp nhất FE ở App/API registry/PriceSummary/PaymentPanel/BookingResult/Checkout/MyBookings: giữ quote/intent/idempotency, lấy giá Backend, bổ sung payment record cho receipt, ghép route/RBAC và UI Thạch.

## Lỗi thực tế đã sửa

1. Checkout/search/detail/manager và toast giới hạn so sánh còn nhãn VI khi chọn EN. Đã nối lại i18n, bổ sung 182 chuỗi EN/VI, giữ nguyên dữ liệu phòng và nội dung VI; Playwright chạy lại đạt.
2. Đổi lịch chồng một phần ngày của chính booking bị UI coi là xung đột. Bộ kiểm tra nay dùng cùng tập ngày loại trừ booking hiện tại như lịch hiển thị; Backend vẫn kiểm tra transaction/constraint. Test mới xác nhận ngày của chính đơn được phép và ngày của đơn khác vẫn bị chặn.
3. Đơn có ưu đãi trước đây hiển thị lý do khóa đổi lịch như stay đã bắt đầu. Nay nêu đúng policy promotion/voucher. Ngày giờ receipt theo locale hiện tại.

## Kết quả kiểm chứng

Các con số ở các hàng là các lần chạy riêng, không cộng test chạy lại thành test duy nhất.

| Lượt chạy | PASS | FAIL | SKIP | BLOCKED |
| --- | ---: | ---: | ---: | ---: |
| BE mặc định: Identity 39, Booking 173, Notification 55 | 267 | 0 | 5 | 0 |
| Năm PostgreSQL opt-in được bật chạy riêng | 5 | 0 | 0 | 0 |
| FE full suite trước test regression mới | 343 | 0 | 0 | 0 |
| FE sau sửa đổi lịch: 3 file, gồm regression mới | 30 | 0 | 0 | 0 |
| Live API: bảy nhóm nghiệp vụ | 7 | 0 | 0 | 0 |
| Playwright: 78 route + 27 workflow | 105 | 0 | 2 nhóm | 0 |

Booking syntax check và FE production build cuối cùng đạt. Build còn cảnh báo bundle lớn hơn 500 kB, không phải lỗi build. Full FE đã chạy thực tế; không tuyên bố 373 test riêng biệt hoặc full suite đã có test thứ 344. Lượt 30 test sau sửa xác minh các trang bị ảnh hưởng và regression mới.

Playwright dùng Node thông thường, package cache có sẵn và Chrome headless; gọi API localhost thật, không route mocking. Vai trò: Guest, Customer, Admin, Manager, Receptionist, Housekeeping, Support. Matrix: EN 1440×900 và VI 390×844. Tất cả route đã kiểm tra render hoàn chỉnh, quyền truy cập, raw i18n namespace key, page errors, API 500 và overflow toàn trang >8 px.

Workflow đã chạy: tìm/lọc/so sánh/tray; checkout ba bước và booking result; voucher quote và booking; reschedule chồng ngày của chính đơn; MOCK payment và chặn đổi số đêm đã trả tiền; thông báo và API `409 BOOKING_DISCOUNT_LOCKED`; lễ tân check-in, customer order dịch vụ qua UI, staff chuyển trạng thái tới completed, transfer và checkout; support claim/reply và khách nhận tin trong live chat; denial Customer→admin/operations, Housekeeping→revenue, Guest→checkout, IDOR không lộ đơn và session revocation→login.

API bổ sung xác minh membership/loyalty accrual/reversal, discounted same-tier transfer giữ snapshot, cross-tier rejection, invoice/refund, race đặt cùng phòng chỉ một 201/một 409, admin/settings/audit và housekeeping. Các HTTP 401/403/404/409 đúng kỳ vọng được phân biệt với lỗi bất ngờ.

## PostgreSQL và migration

**Thạch không thêm migration. 001–017 có nội dung canonical LF giống main và không có migration diff trên source Thạch. Không cần schema mới trước khi deploy Thạch nếu production đã ở 017.** Không kiểm tra ledger Neon production trong phiên này.

| Migration Booking | So với main |
| --- | --- |
| `001_create_booking_schema.sql` | Không đổi |
| `002_hotel_booking.sql` | Không đổi |
| `003_payments.sql` | Không đổi |
| `004_room_media.sql` | Không đổi |
| `005_reviews.sql` | Không đổi |
| `006_operations_foundation.sql` | Không đổi |
| `007_operations_stay_checkout_outbox_event.sql` | Không đổi |
| `008_operations_maintenance_requests_logs.sql` | Không đổi |
| `009_hotel_services.sql` | Không đổi |
| `010_service_orders.sql` | Không đổi |
| `011_service_order_management.sql` | Không đổi |
| `012_service_catalog_administration.sql` | Không đổi |
| `013_memberships.sql` | Không đổi |
| `014_loyalty_points.sql` | Không đổi |
| `015_refunds.sql` | Không đổi |
| `016_invoices.sql` | Không đổi |
| `017_vouchers_promotions.sql` | Không đổi |

`scripts/migrate-neon-commerce.mjs` có trong Backend thật. Không đổi runner hoặc allowlist. SHA-256 từng file nằm trong `D:/rms/cloudstay-thach-work/migration-evidence.json` (chuẩn hóa CRLF/LF trước khi so sánh).

Đã tạo hai database QA mới `cloudstay_thach_codex_fresh_mxgaxqcf` và `cloudstay_thach_codex_upgrade_mxgaxqcf`, không drop/reset database hiện hữu. Fresh 001–017 đạt; upgrade 001–008→seed→009–017 đạt, giữ hàng baseline; chạy lại ledger idempotent và rollback probe đạt; cấu trúc cột fresh/upgrade giống nhau.

Owner không được giả định đồng nhất: kiểm chứng upgrade với `booking.rooms` do `postgres` sở hữu và các bảng khác do `neondb_owner` sở hữu. Runtime `booking_app` không superuser/CREATEDB/CREATEROLE, không member owner, không CREATE trong booking schema; DDL probe bị từ chối. Dùng grants DML theo bảng cho harness mới.

Binary main cũ `7c10f36` thực sự tạo/đọc booking trên schema 017 và đọc lại sau khi binary mới reschedule. Đây là bằng chứng tương thích code/schema cho baseline Hiền hiện tại, không mở rộng thành bảo đảm cho mọi binary Nam cũ trước 017.

## Evidence và giới hạn

- Tóm tắt máy đọc được đã commit: [THACH-QA-RESULTS.json](THACH-QA-RESULTS.json).
- Browser JSON cuối: `D:/rms/cloudstay-thach-work/browser-final-results.json`; log gốc và các lượt phát hiện lỗi vẫn giữ ở cùng thư mục.
- Screenshot: `D:/aecloud/MiroCloudFE/output/playwright/thach/`. Ví dụ `checkout-voucher-en.png`, `booking-paid-en.png`, `compare-en.png`, `manager-vi-_admin_rooms.png`, `operations-after-checkout-en.png`, `live-chat-en.png`, `support-reply-en.png`, `revoked-session-login-en.png`. Đã mở kiểm tra ảnh checkout EN và manager mobile VI.
- Private config/fixture nằm ngoài Git; không commit credential/token/connection string. Audit staged code không phát hiện secret hoặc conflict marker; diff check đạt.
- Một lỗi Notification 500 ban đầu là PostgreSQL `ETIMEDOUT` trong lúc môi trường Docker gián đoạn. Docker Engine và Vite sau đó đã dừng ngoài tiến trình kiểm thử; chỉ khởi động lại các container đã exit. Vite được khôi phục đúng biến môi trường QA 3201–3203 (default file cũ trỏ localhost 3001–3003). Matrix cuối các trang bị ảnh hưởng đạt 38/38, không 500/page error. Không truy cập API production.
- Các lỗi selector/race của harness được sửa theo DOM thực tế (đợi restore/content, drawer tự mở sau Claim, chọn đúng ô reply); không bỏ assertion nghiệp vụ để che lỗi.
- SKIP: chưa chạy mọi route ở hai tổ hợp ngược EN mobile/VI desktop; chưa upload/replace file Cloudinary thật. Quản trị CRUD/settings/refund được kiểm qua API/unit và browser route, không tuyên bố mọi thao tác admin đều đã click E2E.
- Cloud smoke, Render/Cloudflare rollout và Neon production: **chưa chạy theo giới hạn nhiệm vụ**, không ghi PASS. Không phát triển AI hoặc Google Login, không chạm miro-* / RMS-AI / mirocloudfe.pages.dev.

## Trạng thái bàn giao

**Tích hợp local hoàn tất; source và lịch sử đóng góp được giữ; main local đã nhập code; production chưa được thay đổi.** Môi trường QA để chạy cho nghiệm thu tại http://127.0.0.1:5177. Xem [THACH-RELEASE-RUNBOOK.md](THACH-RELEASE-RUNBOOK.md) cho lần phát hành được ủy quyền riêng.
