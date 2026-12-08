# CLOUDSTAY 2.0 — BÁO CÁO NGHIỆM THU CUỐI GIAI ĐOẠN 4 (MODULE KHÁNH)

- **Phạm vi chính thức**: Sheet `04 Khanh` (`K01–K20`) trong `CloudStay_2.0_Phan_cong_nhom.xlsx`
- **Backend Repository**: `d:\aecloud\cloud-room-booking` (branch `feat/platform-rbac-admin`, chưa commit/push/merge)
- **Frontend Repository**: `d:\aecloud\MiroCloudFE` (branch `fix/full-ui-typography-responsive`, chưa commit/push/merge)
- **Môi trường kiểm thử**: Local PostgreSQL 17 Docker (`127.0.0.1:5434`, `compose.local.yaml`), `identity-service` (`:3001`), `booking-service` (`:3002`), `notification-service` (`:3003`), Frontend Vite (`http://localhost:5173/`)
- **Tài liệu bàn giao đi kèm**: [KHANH-FINAL-HANDOFF.md](../team/KHANH-FINAL-HANDOFF.md)

---

## 1. Executive Summary

Phân hệ **Platform & Administration (Khánh)** đã hoàn thành toàn bộ công việc Phase 4 trong đúng ranh giới `K01–K20` (sheet `04 Khanh`), không tạo microservice mới, không chỉnh sửa nghiệp vụ Booking/Payment/Reviews/Room Media/Operations của Thạch, Hiền, Nam, và giữ nguyên hệ thống xác thực + Design System hiện có.

- **Những bổ sung trọng tâm ở Phase 4**:
  1. **K03 — Forgot Password & Reset Password**: Hoàn thiện Backend (`POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`, migration `004_password_reset_and_avatar.sql`), Frontend (`/forgot-password`, `/reset-password`), bảo mật SHA-256 token hash dùng 1 lần, rate-limit `<= 5 req/15m`, chống email enumeration, thu hồi session cũ (`session_version`), và trả lỗi trung thực `503 EMAIL_SERVICE_NOT_CONFIGURED` khi chưa cấu hình SMTP.
  2. **K05 — Upload Avatar & Thông tin liên hệ**: Bổ sung upload ảnh đa lớp client + server (`POST /api/v1/users/me/avatar`, `DELETE /api/v1/users/me/avatar`, `multer` memoryStorage `<= 2 MB`, kiểm tra magic bytes JPEG/PNG/WebP, chặn SVG/executable), xem trước ảnh, xác nhận `<ConfirmDialog>` khi xóa, fallback chữ viết tắt, và trả lỗi trung thực `503 STORAGE_NOT_CONFIGURED` khi chưa cấu hình Cloudinary.
  3. **K13/K14 — Customer Support Close Flow**: Bổ sung quyền và UI cho Khách hàng chủ động đóng ticket (`POST /api/v1/support/tickets/:id/close`) kèm `<ConfirmDialog>` xác nhận.
  4. **Sửa triệt để race condition logout (`100ms` timeout)** tại `AuthContext.jsx` / `Header.jsx` / `DashboardLayout.jsx` và vá 3 lỗi phát hiện từ lần chạy Browser E2E đầu (route alias `/account/profile -> /account`, tràn ngang `6px` tại `/forgot-password` 360px, tràn ngang `17px/47px` tại `/account` 390px/360px khi email dài).

---

## 2. Bảng Tiến Độ `K01–K20` (Sheet `04 Khanh`)

| Mã | Nhiệm vụ | Mức độ | Trạng thái sau Phase 4 | Trạng thái Excel (`04 Khanh`) | Bằng chứng & Ghi chú trung thực |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `K01` | Đăng ký và đăng nhập | P0 | Hoàn thành | `Hoàn thành` | JWT, register 201, login, session restore; PASS unit/integration + Browser E2E trên Postgres 17 local. |
| `K02` | Đăng nhập Google | P2 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo quy tắc Phase 3–4; không triển khai hay giả lập OAuth. |
| `K03` | Quên và đổi mật khẩu | P1 | Hoàn thành phần code & bảo mật; **chờ SMTP provider thật** | `Đang làm` | Đổi mật khẩu (`/account/security`, revoke `session_version`) PASS live; Forgot/Reset code + UI + unit tests PASS; gửi email thật đang chờ biến `SMTP_*` (trả `503 EMAIL_SERVICE_NOT_CONFIGURED` trung thực). |
| `K04` | Hồ sơ cá nhân | P0 | Hoàn thành | `Hoàn thành` | Cập nhật họ tên/SĐT/ngôn ngữ/Avatar URL (`/account`), không cho tự nâng quyền; PASS live E2E + reload persistence. |
| `K05` | Avatar và liên hệ | P1 | Hoàn thành phần code, validate & xóa; **chờ Cloudinary credential** | `Đang làm` | Validate magic bytes (chặn SVG), preview, xác nhận xóa về chữ viết tắt, Avatar URL + SĐT PASS live; upload file lên cloud chờ biến `CLOUDINARY_*` (trả `503 STORAGE_NOT_CONFIGURED` trung thực). |
| `K06` | Phân quyền 7 vai trò | P0 | Hoàn thành | `Hoàn thành` | 6 role xác thực (`CUSTOMER`/`USER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER`, `ADMIN`) + `GUEST`; verify 401/403 tại BE & FE (`403 /forbidden`). |
| `K07` | Super Admin Dashboard | P0 | Hoàn thành | `Hoàn thành` | Thống kê tài khoản, đăng ký theo ngày, audit gần đây, unread notification count tại `/admin`; PASS live E2E. |
| `K08` | Quản lý tài khoản/nhân viên | P0 | Hoàn thành | `Hoàn thành` | Tìm kiếm, xem chi tiết, khóa/mở khóa (`ADMIN` tự bảo vệ & bảo vệ admin cuối), tạo nhân viên không có `ADMIN`; PASS live E2E + reload. |
| `K09` | Quản lý quyền truy cập | P0 | Hoàn thành | `Hoàn thành` | Chỉ `ADMIN` đổi role; `/admin/roles` hiển thị ma trận read-only rõ ràng; PASS 403/409 protection. |
| `K10` | AI Hotel Assistant | P1 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3–4. |
| `K11` | Gợi ý thông minh | P2 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3–4. |
| `K12` | Live Chat | P2 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3–4. |
| `K13` | Customer Support Center | P0 | Hoàn thành | `Hoàn thành` | Fullstack Postgres (`support_tickets`, `support_ticket_messages`, `support_ticket_history`); verify đủ tạo -> claim -> trả lời 2 chiều -> resolve -> customer close (`CLOSED`) trên DB thật. |
| `K14` | Quản lý khiếu nại | P1 | Hoàn thành | `Hoàn thành` | Tích hợp trực tiếp vào Support Center (6 category gồm `COMPLAINT`, priority, lịch sử xử lý); không tách hệ thống riêng. |
| `K15` | Notification Center | P0 | Hoàn thành | `Hoàn thành` | Danh sách thông báo, unread count, mark read / read-all trên `notification-service` (`:3003`); PASS unit/live E2E. |
| `K16` | Notification realtime | P0 | Hoàn thành | `Hoàn thành` | WebSocket `/ws` xác thực `AUTH`, lọc audience `USER`/`ADMIN`, reject mismatched `Origin`; PASS `notification-service` tests & live stack. |
| `K17` | FAQ và nội dung website | P1 | Hoàn thành | `Hoàn thành` | CMS cơ bản (`faqs`, `website_contents`); Public API chỉ trả `is_published = true`; PASS Admin tạo/ẩn/hiện/xóa đồng bộ sang `/help`. |
| `K18` | Cài đặt hệ thống | P1 | Hoàn thành | `Hoàn thành` | Allow-list cấu hình khách sạn & chính sách qua API thật và Public Settings; PASS quyền chỉnh sửa & reload. |
| `K19` | Đa ngôn ngữ | P2 | Tạm hoãn | `Chưa làm` | Tạm hoãn theo chỉ thị Phase 3–4. |
| `K20` | Tích hợp và triển khai | P0 | Bị chặn quy trình nhóm | `Bị chặn` | Phần Khánh đã build & test tích hợp cục bộ trên Docker Postgres 17; **chờ** review PR, merge với Thạch/Hiền/Nam và deploy tập trung (chưa git commit/push/merge/deploy theo quy tắc). |

---

## 3. Những Gì Đã Triển Khai & Xác Minh

- **Backend (`services/identity-service`)**:
  - Migration `004_password_reset_and_avatar.sql` (cột nội bộ `avatar_public_id` và bảng `identity.password_reset_tokens`) đã áp dụng sạch trên Docker PostgreSQL 17 local (`001` -> `004`).
  - Modules mới: `src/utils/avatar-image.js`, `src/services/mail-service.js`, `src/services/avatar-storage.js`, `tests/k03-k05-phase4.test.js`.
  - Cập nhật `user-repository.js`, `identity-service.js`, `identity-controller.js`, `support-service.js`, `support-controller.js`, `app.js`, `routes/index.js`, `config/env.js`.
  - **Không sửa** `services/booking-service/` và `services/notification-service/`.
- **Frontend (`MiroCloudFE`)**:
  - Pages mới: `src/pages/ForgotPasswordPage.jsx`, `src/pages/ResetPasswordPage.jsx`; hỗ trợ routes `/forgot-password`, `/reset-password`, `/account/profile -> /account`.
  - Cập nhật `ProfilePage.jsx` (K05 upload/validation/confirm remove + responsive email wrap), `SecurityPage.jsx`, `LoginPage.jsx`, `RegisterPage.jsx`, `passwordUtils.js`, `TicketDetailDrawer.jsx` (Customer `"Đóng yêu cầu"` + `<ConfirmDialog>`), `AdminAuditLogsPage.jsx`, `AdminSettingsPage.jsx`, `AuthContext.jsx` + `Header.jsx` + `DashboardLayout.jsx` (gỡ `100ms` timeout logout race), `ui.css`, `platform.css`.
  - Unit/Integration tests mới & cập nhật: `src/features/platform/auth/Phase4K03K05.test.jsx`, `AccountPages.test.jsx`, `AuthFlow.test.jsx`, `SupportAndHelp.test.jsx`, `contracts.test.js`.

---

## 4. Hạng Mục Tạm Hoãn, Ngoài Roadmap & Blockers

1. **Blockers môi trường ngoài phạm vi dự án (xử lý trung thực, không giả lập)**:
   - **SMTP Email Credentials (K03)**: Toàn bộ `.env*` chưa có `SMTP_HOST` / `SMTP_FROM` hợp lệ -> `POST /api/v1/auth/forgot-password` trả `503 EMAIL_SERVICE_NOT_CONFIGURED`, UI hiển thị cảnh báo trung thực. Khi cấu hình `SMTP_*`, adapter `nodemailer` hoạt động ngay không cần sửa code.
   - **Cloudinary Credentials (K05)**: `.env` cục bộ chưa set `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` -> `POST /api/v1/users/me/avatar` trả `503 STORAGE_NOT_CONFIGURED`. Validate magic bytes, preview và Avatar URL vẫn hoạt động bình thường.
2. **Tính năng tạm hoãn theo chỉ thị Phase 3–4**: `K02` (Google Login), `K10` (AI), `K11` (Recommendation), `K12` (Live Chat), `K19` (Đa ngôn ngữ), Announcement Center, Support Analytics nâng cao, CSAT, Quick Search, Activity Timeline nâng cao.
3. **Thành phần có sẵn từ Phase 2 giữ nguyên chờ Lead quyết định**: `/admin/audit-logs`, `/dev/ui` (DEV only), shell `/management` & `/operations/*`.

---

## 5. Final Security Review Summary

1. **Chống leo thang đặc quyền (Role Escalation)**: `/auth/register` cố định role `CUSTOMER`; `PATCH /users/me` reject field lạ qua Zod `.strict()`; `POST /admin/staff` & `PATCH /admin/staff/:id` chặn role `ADMIN` (`400`/`409 ADMIN_PROTECTED`); `admin` tự khóa/tự hạ quyền hoặc tác động `ADMIN` cuối bị chặn `409`.
2. **Ownership & Bảo vệ dữ liệu nhạy cảm**: Support ticket (`listMine`, `getTicket`, `postMessage`, `closeTicket`) kiểm tra `customer_id === actor.id` đối với `CUSTOMER`; `avatar_public_id` được loại bỏ ở `toPublicUser()`; `CLOUDINARY_API_SECRET` và `SMTP_PASS` chỉ đọc tại server.
3. **Hardening Forgot/Reset Password (K03)**:
   - Sinh 32 bytes CSPRNG (`crypto.randomBytes(32).toString("hex")`), chỉ lưu `SHA-256` hash (`token_hash`), đặt TTL ngắn (`PASSWORD_RESET_TTL_MINUTES`), đánh dấu dùng 1 lần (`used_at`) trong transaction.
   - Rate-limit `<= 5 req / 15 phút` trên `/api/v1/auth/forgot-password`.
   - Phản hồi đồng nhất khi mail service bật (không lộ email có tồn tại hay không), không ghi token/URL vào log hay trả qua public API, tăng `session_version` khi reset thành công.
4. **Session Invalidation, Logout Race & Stateless JWT Limitation**:
   - Đã loại bỏ `setTimeout(100)` trong `AuthContext.jsx` khi đăng xuất (`navigate("/", { replace: true }); logout();`) và thêm `LogoutResetWatcher`; chuyển đổi tài khoản nhanh qua cả 6 vai trò hoạt động tức thì không kẹt route cũ.
   - **Giới hạn kiến trúc đã ghi nhận**: `identity-service` (và endpoint tạo booking của `booking-service`) kiểm tra DB `session_version` + `status` tức thì; các route stateless JWT khác của `booking-service` và `notification-service` xác thực bằng `jwt.verify` (`sv` claim) nên tồn tại cửa sổ hiệu lực tối đa bằng `JWT_EXPIRES_IN` (`1h`) trừ khi gọi thêm `/internal/v1/users/:id/status`.
5. **Upload Avatar Security (K05)**: Giới hạn `<= 2 MB`, kiểm tra cả MIME khai báo lẫn **magic bytes** thực tế (JPEG/PNG/WebP), từ chối SVG (chống stored XSS) và tệp thực thi ở cả FE lẫn BE.
6. **XSS, SQL Injection, WebSocket & Audience**: `0` sử dụng `dangerouslySetInnerHTML` trong `MiroCloudFE`; toàn bộ truy vấn PostgreSQL dùng parameterized `$1..$n`; `/ws` yêu cầu handshake `AUTH`, kiểm tra `Origin` allow-list và cô lập signal theo audience `USER` / `ADMIN`.

---

## 6. Test, Build & Browser E2E Results (Sau Chỉnh Sửa Cuối)

1. **Backend Regression (`d:\aecloud\cloud-room-booking`)**:
   - `npm run check`: **PASS** (exit `0` cho `identity-service`, `booking-service`, `notification-service`).
   - `npm test`: **PASS (`153/153`, `0` fail, `0` skipped)**:
     - `identity-service`: `33/33` PASS (`0` fail, `0` skipped)
     - `booking-service`: `67/67` PASS (`0` fail, `0` skipped — nguyên vẹn Booking, Payment, Reviews, Room Media)
     - `notification-service`: `53/53` PASS (`0` fail, `0` skipped)
2. **Frontend Regression (`d:\aecloud\MiroCloudFE`)**:
   - `npm run test:run` (chạy sạch sau khi dừng container tránh tranh chấp CPU jsdom): **PASS (`33/33` files, `152/152` tests, `55.03s`, `0` fail, `0` skipped)**. *(Lưu ý minh bạch: ở lần chạy trước đó khi Docker Postgres + 3 microservice đang chạy song song, 2 test cũ là `src/App.test.jsx` và `src/pages/admin/AdminBookingsPage.test.jsx` bị timeout 1000ms/5000ms do nghẽn tài nguyên; sau khi dừng tạm container và chạy lại trên cùng mã nguồn đã sửa, cả 33/33 file đều pass).*
   - `npm run build` (`vite build`): **PASS** (`✓ 1805 modules transformed`, `✓ built in 14.57s`, exit `0`).
3. **Browser E2E Thật trên PostgreSQL 17 Local (`http://localhost:5173/`, `VITE_USE_MOCK_API=false`)**:
   - **Vòng kiểm thử đầy đủ 6 nhóm**: PASS toàn bộ luồng Guest (`/`, `/rooms`, `/help`, `/admin -> /login`, `/forgot-password` trả `503` trung thực, `/reset-password`), Customer mới (`e2e.p4.1796537441061@cloudstay.local` đăng ký, sửa SĐT/URL + reload persist, upload SVG bị chặn client, upload PNG báo `503` trung thực, xóa avatar + dialog về `KF`, đổi mật khẩu ép đăng nhập lại, `/notifications`, tạo ticket `SUP-398DCB` + reload), Support (`/support` tiếp nhận, phản hồi, `/admin -> /forbidden` 403, Resolve + reload), Customer đóng ticket (`CLOSED` + reload), Admin (`/admin`, `/admin/users` khóa/mở khóa tài khoản test + reload, `/admin/staff` ẩn role `ADMIN`, `/admin/roles`, `/admin/audit-logs`, `/admin/settings`, `/admin/notifications`, `/admin/faq` tạo -> ẩn/hiện đồng bộ `/help` -> xóa sạch), `MANAGER` (`/management`, chặn `/admin`), `RECEPTIONIST` (`/operations/reception`), `HOUSEKEEPING` (`/operations/housekeeping`), zero console/page errors.
   - **3 lỗi UI/Routing phát hiện & đã sửa ngay -> kiểm thử lại trên trình duyệt**:
     1. `/account/profile` trước đó trả 404 -> đã thêm route chuyển hướng `/account/profile -> /account`.
     2. `/forgot-password` ở `360x800` từng tràn `6px` -> đã sửa `.ui-btn--full` & `.auth-panel` padding, đo lại `390px` & `360px` đạt **`0px` tràn ngang**.
     3. `/account` từng tràn `17px` (`390px`) & `47px` (`360px`) với email dài -> đã thêm `minmax(0, 1fr)` và `overflow-wrap: anywhere` ở `ProfilePage.jsx` & `platform.css`, đo lại cả 4 viewport **`1440x900`, `768x1024`, `390x844`, `360x800` đạt `0px` tràn ngang**, zero console errors.
4. **Git Check Cuối**: Zero conflict markers, zero thay đổi trong `services/booking-service/` và `services/notification-service/`, zero lỗi trailing whitespace trong `src/`, `tests/`, `db/`.

---

## 7. File Đã Đổi / Tạo Mới & Danh Sách Loại Trừ Khi Commit

- **Backend (`cloud-room-booking`)**:
  - Sửa: `services/identity-service/package.json`, `package-lock.json`, `src/app.js`, `src/config/env.js`, `src/routes/index.js`, `src/repositories/user-repository.js`, `src/services/identity-service.js`, `src/controllers/identity-controller.js`.
  - Tạo mới: `services/identity-service/db/migrations/{003_support_and_cms.sql,004_password_reset_and_avatar.sql}`, `src/{controllers,repositories,services}/{support,content}-*.js`, `src/services/{mail-service,avatar-storage}.js`, `src/services/{support,content}-service.js`, `src/utils/avatar-image.js`, `tests/{support-cms,k03-k05-phase4}.test.js`, `docs/reports/{KHANH-PHASE3-PROGRESS-REPORT.md,KHANH-FINAL-ACCEPTANCE-REPORT.md}`, `docs/team/KHANH-FINAL-HANDOFF.md`.
  - **Không commit**: `psql` (0 byte), `.env`, `.env.local`, `.env.docker.local`, `services/*/.env`, `node_modules/`.
- **Frontend (`MiroCloudFE`)**:
  - Sửa: `src/{App,main}.jsx`, `src/contexts/AuthContext.jsx`, `src/routes/ProtectedRoute.jsx`, `src/api/{config,client,http/index,http/identity,http/notifications,http/mapping,http/contracts.test,mock/mockAdapter,mock/store}.js*`, `src/data/mockData.js`, `src/layouts/{MainLayout,AdminLayout,AdminLayout.test}.jsx`, `src/components/common/{Header,Header.test,Footer,StatusBadge}.jsx`, `src/pages/{LoginPage,RegisterPage,ForbiddenPage,NotFoundPage,NotificationsPage}.jsx`, `src/pages/admin/{AdminDashboardPage,AdminNotificationsPage,AdminUsersPage}.jsx`, `src/styles/index.css`.
  - Tạo mới: `src/api/http/{content,support}.js`, `src/contexts/PublicSettingsContext.jsx`, `src/features/platform/**`, `src/pages/{ForgotPasswordPage,ResetPasswordPage,HelpCenterPage}.jsx`, `src/pages/admin/{AdminAuditLogsPage,AdminFaqContentPage,AdminRolesPage,AdminSettingsPage,AdminStaffPage,AdminSupportPage}.jsx`, `src/routes/moduleRegistry.jsx`, `src/shared/**`, `src/styles/{platform,tokens,ui}.css`, `docs/**`.
  - **Không commit**: `ui-dialog-hook-review.txt`, `ui-full-review.patch`, `ui-review.patch`, `.env.local`, `.env.development.local`, `dist/`, `node_modules/`.

---

## 8. Next Steps Cho Team & Lead

1. **Lead**: Review PR và merge Backend (`feat/platform-rbac-admin`) trước Frontend (`fix/full-ui-typography-responsive`) theo hướng dẫn tại [KHANH-FINAL-HANDOFF.md](../team/KHANH-FINAL-HANDOFF.md); loại trừ các file tạm/secret trước khi `git add`.
2. **Thạch / Hiền / Nam**: Sử dụng Auth/RBAC contract, `DashboardLayout`, `src/shared/ui`, `moduleRegistry.jsx`, Notification `/ws` contract, và đặt migration mới từ `booking-service/db/migrations/006+`.
3. **Trước khi Go-Live (`K20`)**: Bổ sung biến `SMTP_*` và `CLOUDINARY_*` cho môi trường mục tiêu nếu muốn kích hoạt gửi email reset password (K03) & upload avatar trực tiếp (K05), kiểm thử tích hợp liên phân hệ toàn đội và thực hiện deploy.
