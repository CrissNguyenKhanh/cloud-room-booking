# CLOUDSTAY 2.0 — BÁO CÁO TIẾN ĐỘ PHASE 3 (KHÁNH — BACKEND)

- **Phạm vi chính thức**: Sheet `04 Khanh` (`K01–K20`) trong `CloudStay_2.0_Phan_cong_nhom.xlsx`
- **Repository**: `d:\aecloud\cloud-room-booking` (branch hiện tại: `feat/platform-rbac-admin`)
- **Module phụ trách**: `services/identity-service`, `services/notification-service` (không sửa nghiệp vụ `booking-service`, Payment hoặc Operations; không tạo microservice mới; chưa commit/push/merge/deploy)

---

## 1. Tóm tắt kết quả Phase 3 (Scope Correction)

1. **Bảo toàn & nghiệm thu nền tảng hiện tại trên PostgreSQL local (`127.0.0.1:5434`)**:
   - Giữ nguyên kiến trúc Backend Foundation, Authentication JWT, RBAC 7 vai trò và `notification-service`.
   - Seed 7 tài khoản demo vào PostgreSQL local (`admin@cloudstay.local`, `manager@cloudstay.local`, `receptionist@cloudstay.local`, `housekeeping@cloudstay.local`, `support@cloudstay.local`, `customer1@cloudstay.local`, `customer2@cloudstay.local`).
   - Đã chạy kiểm thử thực tế trên API thật (`127.0.0.1:3001`, `3002`, `3003` + WebSocket `ws://127.0.0.1:3003/ws`) đối với **K01, K04, K06, K07, K08, K09, K15, K16, K18** -> **9/9 nhóm PASS**.

2. **Triển khai bổ sung K13, K14, K17 trong `services/identity-service`**:
   - **Migration**: [003_support_and_cms.sql](file:///d:/aecloud/cloud-room-booking/services/identity-service/db/migrations/003_support_and_cms.sql) tạo 5 bảng mới trong schema `identity`:
     - `identity.support_tickets` (`ticket_code`, `customer_id`, `assigned_to`, `category` in `BOOKING | PAYMENT | ACCOUNT | SERVICE | COMPLAINT | OTHER`, `priority` in `LOW | NORMAL | HIGH | URGENT`, `booking_code`, `subject`, `description`, `status` in `OPEN | IN_PROGRESS | RESOLVED | CLOSED`, `resolution_note`, `resolved_at`, `closed_at`)
     - `identity.support_ticket_messages`
     - `identity.support_ticket_history`
     - `identity.faqs` (`category` in `BOOKING | PAYMENT | CHECKIN | POLICY | ACCOUNT | GENERAL`, `question`, `answer`, `sort_order`, `is_published`) + seed idempotent 6 FAQ ban đầu
     - `identity.website_contents` (`slug`, `content_type` in `POLICY | GUIDE`, `title`, `summary`, `body`, `sort_order`, `is_published`) + seed idempotent 4 chính sách cơ bản (`checkin-checkout-policy`, `cancellation-policy`, `house-rules`, `privacy-policy`)
   - **API K13 & K14 (Customer Support Center tích hợp Khiếu nại)**:
     - `POST /api/v1/support/tickets` (tạo ticket, sinh `ticket_code`, kiểm tra phân loại & mức độ ưu tiên)
     - `GET /api/v1/support/tickets/mine` (khách hàng xem danh sách yêu cầu của chính mình)
     - `GET /api/v1/support/tickets` (`SUPPORT` / `ADMIN` xem toàn bộ ticket & lọc theo trạng thái, phân loại, ưu tiên, người phụ trách, từ khóa)
     - `GET /api/v1/support/tickets/:id` (kiểm tra ownership với khách hàng, hoặc quyền `SUPPORT` / `ADMIN`)
     - `POST /api/v1/support/tickets/:id/claim` (`SUPPORT` / `ADMIN` tiếp nhận ticket, chuyển `OPEN -> IN_PROGRESS`, ghi `support_ticket_history`)
     - `POST /api/v1/support/tickets/:id/messages` (gửi phản hồi theo ownership / vai trò `SUPPORT` / `ADMIN`)
     - `PATCH /api/v1/support/tickets/:id/status` (chuyển trạng thái `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`, cập nhật phân loại/ưu tiên/ghi chú xử lý, ghi lịch sử xử lý)
   - **API K17 (FAQ và nội dung website cơ bản)**:
     - Public API (chỉ trả bản ghi `is_published = true`): `GET /api/v1/faqs`, `GET /api/v1/contents`
     - Admin CMS API (`ADMIN`): `GET /api/v1/admin/faqs`, `POST /api/v1/admin/faqs`, `PATCH /api/v1/admin/faqs/:id`, `DELETE /api/v1/admin/faqs/:id`, `GET /api/v1/admin/contents`, `POST /api/v1/admin/contents`, `PATCH /api/v1/admin/contents/:id`
   - **Files Backend đã tạo / cập nhật**:
     - Tạo mới: `db/migrations/003_support_and_cms.sql`, `src/repositories/support-repository.js`, `src/repositories/content-repository.js`, `src/services/support-service.js`, `src/services/content-service.js`, `src/controllers/support-controller.js`, `src/controllers/content-controller.js`, `tests/support-cms.test.js`
     - Cập nhật: `src/app.js`, `src/routes/index.js`, `package.json` (`check` script)
     - Không chỉnh sửa `services/booking-service` hay `services/notification-service`.

---

## 2. Kết quả kiểm thử & build xác minh sau chỉnh sửa cuối

- **`npm run check` (`cloud-room-booking`)**: **PASS** (exit code `0` cho `identity-service`, `booking-service`, `notification-service`).
- **`npm test` (`cloud-room-booking`)**: **PASS** (`147` pass / `0` fail / `0` skipped):
  - `identity-service`: `27` pass / `0` fail / `0` skipped (gồm `tests/support-cms.test.js`)
  - `booking-service`: `67` pass / `0` fail / `0` skipped
  - `notification-service`: `53` pass / `0` fail / `0` skipped
- **Kiểm thử API thật + PostgreSQL 17 local**:
  - `verify_phase1_2.mjs`: `K01`, `K04`, `K06`, `K07`, `K08`, `K09`, `K15`, `K16`, `K18` đều **PASS** trên `127.0.0.1:3001`/`3002`/`3003` + WebSocket `ws://127.0.0.1:3003/ws`.
  - `verify_k13_k14_k17_live.mjs`: `K13_K14_E2E: PASS` (`ticketCode: SUP-98715E`, `historyCount: 6`), `K17_E2E: PASS` (`seededFaqs: 6`, `seededContents: 4`).
- **Kiểm thử Browser E2E (`http://localhost:5173` kết nối Docker PostgreSQL 17 thật)**:
  - Đã kiểm thử thực tế toàn bộ luồng: `CUSTOMER tạo ticket -> SUPPORT tiếp nhận -> SUPPORT phản hồi -> CUSTOMER phản hồi -> SUPPORT giải quyết -> đóng ticket` (`SUP-44E028`), cùng luồng `ADMIN quản lý FAQ` (tạo, ẩn -> kiểm tra ẩn ở `/help`, hiện -> kiểm tra hiển thị ở `/help`, xóa) và `GUEST` xem `/help`, và các màn hình `/admin/*`.

---

## 3. Bảng tiến độ K01–K20 theo sheet `04 Khanh`

| Mã | Nhiệm vụ | Mức độ | Phase | Phân loại trạng thái | Trạng thái Excel đề xuất (`04 Khanh`) | Ghi chú xác minh & phạm vi |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `K01` | Đăng ký và đăng nhập | P0 | Phase 1 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | JWT, phục hồi phiên, refresh/logout, HTTP API + Browser E2E đều PASS. |
| `K02` | Đăng nhập Google | P2 | Phase 3 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3; không giả lập OAuth. |
| `K03` | Quên và đổi mật khẩu | P1 | Phase 3 | Triển khai 1 phần / Chưa hoàn thành | `Đang làm` | **Đã triển khai + kiểm thử thực tế**: đổi mật khẩu (`/account/security` + thu hồi phiên). **Chưa hoàn thành**: quên mật khẩu (reset token), giữ nguyên theo chỉ thị Phase 3. |
| `K04` | Hồ sơ cá nhân | P0 | Phase 2 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Khách tự cập nhật hồ sơ cá nhân, không cho phép tự nâng quyền; đã test API + DB thật. |
| `K05` | Avatar và liên hệ | P1 | Phase 3 | Triển khai 1 phần / Chưa hoàn thành | `Đang làm` | **Đã triển khai + kiểm thử thực tế**: cập nhật Avatar URL và thông tin liên hệ. **Chưa hoàn thành**: upload file ảnh trực tiếp, giữ nguyên theo chỉ thị Phase 3. |
| `K06` | Phân quyền 7 vai trò | P0 | Phase 1 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Enforce 6 vai trò xác thực + `GUEST` tại Backend middleware và Frontend route guard; đã test 401/403 trên API thật. |
| `K07` | Super Admin Dashboard | P0 | Phase 2 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Tổng quan tài khoản/module và điều hướng đúng quyền trên `/admin`, đã test API + Browser E2E. |
| `K08` | Quản lý tài khoản/nhân viên | P0 | Phase 2 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Tạo nhân viên, tìm kiếm, khóa/mở khóa tài khoản qua API thật + Browser E2E (`/admin/users`, `/admin/staff`). |
| `K09` | Quản lý quyền truy cập | P0 | Phase 1 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Chỉ `ADMIN` được cấp/đổi role; kiểm thử 403 & ownership thành công trên API + Browser (`/admin/roles`). |
| `K10` | AI Hotel Assistant | P1 | Phase 3 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3; không triển khai trong đợt này. |
| `K11` | Gợi ý thông minh | P2 | Phase 3 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3; không triển khai trong đợt này. |
| `K12` | Live Chat | P2 | Phase 3 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3; không triển khai trong đợt này. |
| `K13` | Customer Support Center | P0 | Phase 2 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Fullstack PostgreSQL (`support_tickets`, `support_ticket_messages`, `support_ticket_history`); kiểm thử đủ luồng Customer -> Support -> Resolve -> Close và quyền Admin/RBAC. |
| `K14` | Quản lý khiếu nại | P1 | Phase 3 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Tích hợp trực tiếp vào Support Center (6 phân loại gồm `COMPLAINT`, priority, chuyển trạng thái và lịch sử xử lý); không tách hệ thống riêng. |
| `K15` | Notification Center | P0 | Phase 2 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Thông báo theo user/role, bộ đếm chưa đọc, đánh dấu đã đọc qua `notification-service` + PostgreSQL thật. |
| `K16` | Notification realtime | P0 | Phase 2 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | WebSocket `ws://127.0.0.1:3003/ws` xác thực JWT, lọc audience đúng vai trò/người nhận, đã test live. |
| `K17` | FAQ và nội dung website | P1 | Phase 3 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | CMS cơ bản (`faqs`, `website_contents`); Public API chỉ trả bản ghi công khai (`is_published = true`); đã test Admin CMS + Guest Help Center. |
| `K18` | Cài đặt hệ thống | P1 | Phase 3 | Đã triển khai + Đã kiểm thử thực tế | `Hoàn thành` | Cấu hình thông tin khách sạn & chính sách qua API thật trên PostgreSQL local và Public settings; đã test phân quyền chỉnh sửa. |
| `K19` | Đa ngôn ngữ | P2 | Phase 4 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3. |
| `K20` | Tích hợp và triển khai | P0 | Phase 4 | Chờ tích hợp / Chưa deploy (Bị chặn quy trình nhóm) | `Bị chặn` | Đã chạy E2E cục bộ phần Khánh + Docker local test; **chờ** PR review, tích hợp với phần của Thạch/Hiền/Nam và bước deploy (tạm dừng commit/push/merge/deploy theo quy tắc Phase 3). |

---

## 4. Hạng mục tạm hoãn & hạng mục ngoài roadmap giữ nguyên chờ Lead quyết định

1. **Đã tạm hoãn (không triển khai trong Phase 3)**:
   - `K02` (Google Login), `K10` (AI Hotel Assistant), `K11` (Recommendation), `K12` (Live Chat), `K19` (Đa ngôn ngữ), Announcement Center, Support Analytics nâng cao, Customer Satisfaction System, Admin Quick Search, Activity Timeline nâng cao.
2. **Hạng mục đã có từ Phase 2 nằm ngoài phạm vi hẹp `K01–K20` (giữ nguyên, không xóa để Lead quyết định)**:
   - Frontend Admin Audit Logs (`/admin/audit-logs`, dùng `identity.audit_logs` hiện có hỗ trợ kiểm tra truy vết K08/K09/K13/K14/K17/K18).
   - Frontend DEV Design System Showcase (`/dev/ui`, chỉ bật ở chế độ `DEV`).
   - Frontend Portal Workspace shell (`/management`, `/operations/reception`, `/operations/housekeeping` phục vụ điều hướng sau đăng nhập cho vai trò của Hiền và Nam).
