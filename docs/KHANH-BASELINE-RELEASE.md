# CLOUDSTAY 2.0 — KHANH BASELINE RELEASE

Mốc nền (**Baseline Release**) chính thức của phân hệ **Platform & Administration (Khánh)** trên nhánh `main` của cả hai repository, làm nền tảng ổn định để Leader tích hợp tiếp phần việc của **Thạch**, **Hiền** và **Nam**.

---

## 1. Git Baseline Commit SHAs

| Repository | Source Branch *(giữ nguyên)* | Target Branch | Code Baseline Merge PR | Main Code Commit SHA | Source Commit SHA | CI Checks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Backend (`cloud-room-booking`) | `feat/platform-rbac-admin` | `main` | [PR #11](https://github.com/CrissNguyenKhanh/cloud-room-booking/pull/11) | `74d29879d753752589a3af6c5f56b21ef2d6d4fc` | `3cfd2738e7ae85b42a18773601dd91eac738ce37` | `Backend CI` (Identity / Booking / Notification + Docker build) **SUCCESS** |
| Frontend (`MiroCloudFE`) | `fix/full-ui-typography-responsive` | `main` | [PR #13](https://github.com/CrissNguyenKhanh/MiroCloudFE/pull/13) | `03c48369fd2c815f5bfddd44a1e12981e56f2c8d` | `a67737e1d7a378801c5fbcf00121f27ebf0e67c1` | `Cloudflare Pages: cloudstay-docker-fe` & `mirocloudfe` **SUCCESS** |

> Ghi chú: Tài liệu mốc nền này được bổ sung sau khi cả hai nhánh code đã merge & kiểm thử thành công trên `main`, gửi qua PR tài liệu riêng (không push trực tiếp lên `main`).

---

## 2. Database Migration Versions (`PostgreSQL 17`)

Đã xác minh thực tế 14 bản migration trong cơ sở dữ liệu `cloud_room`:

| Service Schema | Migrations Đã Áp Dụng | Số Kế Tiếp Dành Cho Thành Viên Khác |
| :--- | :--- | :--- |
| `identity` | `001_create_identity_schema.sql` -> `002_rbac_profile_session.sql` -> `003_support_and_cms.sql` -> `004_password_reset_and_avatar.sql` -> `005_google_oauth.sql` -> `006_live_chat.sql` | **`007+`** |
| `booking` | `001_create_booking_schema.sql` -> `002_hotel_booking.sql` -> `003_payments.sql` -> `004_room_media.sql` -> `005_reviews.sql` | **`006+`** |
| `notification` | `001_create_notification_schema.sql` -> `002_admin_notifications.sql` -> `003_notification_indexes.sql` | **`004+`** |

---

## 3. API & WebSocket Contract Hiện Hành

### A. `identity-service` (`:3001` HTTP & `/ws/support`)
- **Health & Public Settings**: `GET /health`, `GET /ready`, `GET /api/v1/settings/public`
- **Authentication & Reset Password (`K01`, `K03`)**:
  - `POST /api/v1/auth/register`, `POST /api/v1/auth/login`
  - `POST /api/v1/auth/forgot-password` (`<= 5 req / 15m`), `POST /api/v1/auth/reset-password` (SHA-256 single-use token hash, TTL 15p, thu hồi `session_version`)
- **Google OAuth (`K02` — đã vô hiệu hóa an toàn mặc định khi chưa cấu hình)**:
  - `GET /api/v1/auth/google/status` -> `{ data: { enabled: false, mode: null, client_id: null } }`
  - `GET /api/v1/auth/google/url`, `POST /api/v1/auth/google/callback`, `POST /api/v1/auth/google` -> trả `503 GOOGLE_OAUTH_NOT_CONFIGURED` khi chưa có `GOOGLE_CLIENT_ID`
- **Profile & Avatar (`K04`, `K05`)**:
  - `GET /api/v1/users/me`, `PATCH /api/v1/users/me` (chỉ whitelist họ tên, SĐT, `preferredLanguage`, `avatarUrl`)
  - `POST /api/v1/users/me/avatar` (field `file`, JPEG/PNG/WebP `<= 2MB`, kiểm tra magic bytes, chặn SVG `415`), `DELETE /api/v1/users/me/avatar` (orphan cleanup), `GET /api/v1/avatars/:fileKey` (`CORP: cross-origin`, `nosniff`)
  - `PATCH /api/v1/users/me/password` (tăng `session_version`)
- **Platform Admin (`K07`, `K08`, `K09`, `K18`)**:
  - `GET /api/v1/admin/dashboard`, `GET /api/v1/admin/users`, `GET /api/v1/admin/users/:id`, `PATCH /api/v1/admin/users/:id/status`, `PATCH /api/v1/admin/users/:id/role`, `POST/PATCH /api/v1/admin/staff`, `GET /api/v1/admin/audit-logs`, `GET/PATCH /api/v1/admin/settings`
- **Support Center, Khiếu nại & Live Chat (`K12`, `K13`, `K14`)**:
  - REST: `POST /api/v1/support/tickets`, `GET /api/v1/support/tickets/mine`, `GET /api/v1/support/tickets`, `GET /api/v1/support/unread-count`, `GET /api/v1/support/tickets/:id`, `GET /api/v1/support/tickets/:id/messages?after=...`, `POST /api/v1/support/tickets/:id/read`, `POST /api/v1/support/tickets/:id/claim`, `POST /api/v1/support/tickets/:id/messages`, `PATCH /api/v1/support/tickets/:id/status`, `POST /api/v1/support/tickets/:id/close`
  - WebSocket `/ws/support`: bắt buộc `AUTH` trong 5s (`1008` nếu sai/hết hạn), kiểm tra `Origin` & ticket ownership / `SUPPORT_MANAGE`; các frame `JOIN_TICKET`, `LEAVE_TICKET`, `SEND_MESSAGE`, `MARK_READ`, `PING`
- **FAQ & Website Contents CMS (`K17`)**:
  - Public: `GET /api/v1/faqs`, `GET /api/v1/contents` (`is_published = true`)
  - Admin: `GET/POST /api/v1/admin/faqs`, `PATCH/DELETE /api/v1/admin/faqs/:id`, `GET/POST /api/v1/admin/contents`, `PATCH /api/v1/admin/contents/:id`
- **Internal Cross-Service Auth**: `GET /internal/v1/users/:id/status` (bảo vệ bằng `X-Service-Key`)

### B. `notification-service` (`:3003` HTTP & `/ws`)
- `GET /health`, `GET /ready`, `POST /internal/v1/events` (`X-Service-Key`)
- `GET /api/v1/notifications`, `GET /api/v1/notifications/unread-count`, `PATCH /api/v1/notifications/read-all`, `PATCH /api/v1/notifications/:id/read`
- WebSocket `/ws`: xác thực JWT + live `sessionVerifier` (chặn `1008` nếu phiên bị thu hồi)

### C. `booking-service` (`:3002`)
- Toàn bộ endpoints phòng, tìm phòng, media, đánh giá, đặt phòng, thanh toán và admin bookings/rooms giữ nguyên backward compatibility và đã nối `identityClient` để xác thực `session_version` & `status` live.

---

## 4. Hợp Đồng Phân Quyền RBAC (7 Vai Trò)

Định nghĩa tại [ROLE-PERMISSION-MATRIX.md](./contracts/ROLE-PERMISSION-MATRIX.md) và đồng bộ giữa `identity-service`, `booking-service`, `notification-service`, `MiroCloudFE`:

| Vai trò | Mô tả | Route mặc định sau login | Khả năng truy cập `/admin/*` |
| :--- | :--- | :--- | :--- |
| `GUEST` | Khách chưa đăng nhập | `/` | Chuyển về `/login` |
| `CUSTOMER` | Khách hàng (role `USER` cũ map về `CUSTOMER`) | `/` | `/forbidden` (`403`) |
| `RECEPTIONIST` | Nhân viên lễ tân | `/operations/reception` | `/forbidden` (`403`) |
| `HOUSEKEEPING` | Nhân viên buồng phòng | `/operations/housekeeping` | `/forbidden` (`403`) |
| `SUPPORT` | Chuyên viên CSKH (`support.manage`) | `/support` | `/forbidden` (`403`) |
| `MANAGER` | Quản lý khách sạn (`management`, `support`) | `/management` | `/forbidden` (`403`) |
| `ADMIN` | Quản trị viên hệ thống | `/admin` | Toàn quyền `/admin/*` |

- **Middleware chuẩn**: `authMiddleware(config, verifier?)`, `requireRole`, `requireAnyRole`, `requirePermission`, `requireOwnership`, `internalAuth`.
- **Invariants**: Default deny trên token thiếu/sai role; chống tự khóa & chống khóa/hạ quyền `ADMIN` cuối cùng (`409`); đổi mật khẩu, reset mật khẩu, đổi role hoặc khóa user đều tăng `session_version` và thu hồi phiên trên toàn bộ 3 service.

---

## 5. Frontend Routes Chính Thức (`MiroCloudFE`)

- **Public & Auth**: `/`, `/rooms`, `/rooms/:id`, `/help`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/google/callback`, `/forbidden`, `*` (404)
- **Customer & Shared Authenticated**: `/checkout/:roomId`, `/booking/success/:bookingId`, `/bookings`, `/reviews`, `/notifications`, `/account` (`/account/profile` -> `/account`), `/account/security`, `/account/support` (`CUSTOMER` only)
- **Staff Portals (`STAFF_PORTAL_ROUTES` trong `moduleRegistry.jsx`)**: `/management`, `/operations/reception`, `/operations/housekeeping`, `/support`
- **Admin Portal (`/admin/*`)**: `/admin`, `/admin/rooms`, `/admin/bookings`, `/admin/reviews`, `/admin/notifications`, `/admin/users`, `/admin/staff`, `/admin/roles`, `/admin/audit-logs`, `/admin/settings`, `/admin/support`, `/admin/faq`, `/admin/outbox`
- **Floating Global Widget (`MainLayout.jsx`)**: `LiveChatWidget` tích hợp đồng bộ `supportSocket.js` & REST.

---

## 6. Yêu Cầu Biến Môi Trường (Environment Requirements)

- **Frontend (`MiroCloudFE/.env.example`)**: giữ `VITE_USE_MOCK_API=false` mặc định cho build production; yêu cầu đủ `VITE_IDENTITY_API_URL`, `VITE_BOOKING_API_URL`, `VITE_NOTIFICATION_API_URL`.
- **Backend (`cloud-room-booking/.env.example` / `.env.local.example`)**:
  - Core DB/JWT/Service: `IDENTITY_DATABASE_URL`, `BOOKING_DATABASE_URL`, `NOTIFICATION_DATABASE_URL`, `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `INTERNAL_SERVICE_KEY`, `FRONTEND_ORIGIN`, `IDENTITY_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `PUBLIC_IDENTITY_URL`.
  - Email Password Reset (`K03`): Local dùng sẵn container `mailpit` (`mailpit:1025` / UI `:8025`); Cloud/Production cấu hình `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
  - Avatar Storage (`K05`): Local dùng `AVATAR_STORAGE_DRIVER=auto` + `AVATAR_LOCAL_DIR=/app/storage/avatars` (volume `avatar-data`); Production multi-instance cấu hình `AVATAR_STORAGE_DRIVER=cloudinary` + `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
  - Google OAuth (`K02` — tạm hoãn): để trống `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` để giữ trạng thái vô hiệu hóa an toàn.

---

## 7. Kết Quả Kiểm Thử Post-Merge Trên Nhánh `main`

| Hạng mục | Kết quả |
| :--- | :--- |
| Backend CI (`GitHub Actions`) | **SUCCESS** (`identity-service`, `booking-service`, `notification-service` + Docker build) |
| Frontend CI (`Cloudflare Pages`) | **SUCCESS** (`cloudstay-docker-fe`, `mirocloudfe`) |
| Backend Syntax & Tests trên `main` | `npm run check` PASS (`0`); `npm test` **`160 / 160` PASS** (`38` Identity + `68` Booking + `54` Notification) |
| Frontend Tests & Build trên `main` | `npx vitest run --maxWorkers=2`: **`34 / 34` files, `159 / 159` PASS**; `npm run build`: PASS (`1846 modules`, `7.10s`) |
| Docker Stack từ `main` (`compose.local.yaml`) | **5 / 5 containers healthy** (`postgres:5434`, `mailpit:8025`, `identity:3001`, `booking:3002`, `notification:3003`); đủ 14 migration đã áp dụng |
| Live API / WS / Security trên `main` | Google `status.enabled=false` + `503`; Mailpit reset + token reuse `400`; revoke session tức thì `401`/`1008` trên `:3001`, `:3002`, `:3003` HTTP & `/ws` + `/ws/support` |
| Browser Smoke Test trên `main` | **6 / 6 luồng & 7 / 7 vai trò PASS**, `0` console errors; Mailpit password reset, PNG avatar upload/reload/delete, VI/EN toggle, 2-tab Live Chat realtime + reload persist, toàn bộ `/admin/*`, portal guards và responsive `1440px`/`360px` (`0px` overflow, `.livechat-panel` `x=12`) |

---

## 8. Tạm Hoãn Chính Thức & Khuyến Nghị Rollback

- **Tạm hoãn trong Baseline Release**: `K02` Google Login *(mã nguồn đã sẵn sàng và tự vô hiệu hóa an toàn)*, `K10` AI Hotel Assistant, `K11` AI Recommendation.
- **Khuyến nghị Rollback an toàn**:
  - Không thực hiện `git reset --hard` hay force push `main`.
  - Nếu cần lùi code sau merge, tạo revert commit chuẩn: `git revert -m 1 <merge-commit-sha>` qua Pull Request mới.
  - Không chạy `DROP TABLE` hay xóa volume PostgreSQL (`postgres-data` / `avatar-data`) trên dữ liệu đang có.
