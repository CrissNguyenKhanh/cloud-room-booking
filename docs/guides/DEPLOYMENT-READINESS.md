# Đánh Giá Sẵn Sàng Triển Khai & Tích Hợp Nhóm (K20 — Deployment Readiness)

## 1. Kiến Trúc Services & Cổng Mạng Đã Kiểm Chứng

| Thành phần | Cổng Local | Giao thức | Phụ thuộc chính |
| :--- | :--- | :--- | :--- |
| Frontend (`MiroCloudFE`) | `:5173` (dev) / static `dist/` | HTTP + WS client | `VITE_IDENTITY_API_URL`, `VITE_BOOKING_API_URL`, `VITE_NOTIFICATION_API_URL` |
| `identity-service` | `:3001` | REST + WS `/ws/support` | PostgreSQL schema `identity`, SMTP/Mailpit, Avatar Disk/Cloudinary, Google OAuth (tùy chọn) |
| `booking-service` | `:3002` | REST | PostgreSQL schema `booking`, gọi internal `:3001/internal/v1/users/:id/status` & `:3003/internal/v1/notifications` |
| `notification-service` | `:3003` | REST + WS `/ws` | PostgreSQL schema `notification`, gọi internal `:3001/internal/v1/users/:id/status` |
| `postgres` (`postgres:17-alpine`) | `:5434` (local) | TCP PostgreSQL | Volume `postgres-data` |
| `mailpit` (`axllent/mailpit`) | `:8025` (UI) / `:1025` (SMTP) | SMTP + HTTP | Chỉ dùng môi trường local/test |

---

## 2. Database Migrations Hiện Hành

- **`identity-service`**: `001` -> `006_live_chat.sql` (đã xác minh cả chạy nâng cấp trên volume đang có lẫn chạy mới từ DB trống hoàn toàn `cloudstay_clean_verify`).
- **`booking-service`**: `001` -> `005_reviews.sql` (đã xác minh chạy sạch trên DB trống).
- **`notification-service`**: `001` -> `003_notification_indexes.sql`.

---

## 3. Security Checklist Pre-Merge

1. **Cross-service Session Revocation**: Đổi mật khẩu, đặt lại mật khẩu, đổi role hoặc khóa tài khoản đều tăng `session_version` và bị từ chối tức thì (`401`/`1008`) trên cả `identity-service`, `booking-service`, và `notification-service` (HTTP & WebSocket).
2. **Không còn `fail-open` ẩn ở môi trường non-test**: `booking-service` nhận `identityClient` ở HTTP routes; `notification-service` kiểm tra live session với `identity-service` qua `IDENTITY_SERVICE_URL` khi `NODE_ENV !== 'test'`.
3. **WebSocket Security**: Cả `/ws` và `/ws/support` bắt buộc bước `AUTH` (timeout 5s -> close `1008`), kiểm tra `Origin` allow-list và kiểm tra quyền/ownership từng ticket room.
4. **Input & File Security**: Upload avatar kiểm tra magic bytes (JPEG/PNG/WebP), từ chối SVG; serving `/api/v1/avatars/:fileKey` dùng strict regex + `nosniff` + `CORP: cross-origin`.
5. **Secrets Hygiene**: Không chứa credential thật trong code/repo; các biến nhạy cảm khai báo qua `.env.docker.local` / secrets trình quản lý cloud.

---

## 4. Điều Kiện Còn Lại Trước Khi Triển Khai Cloud Chính Thức

- [ ] Review PR và merge nhánh `feat/platform-rbac-admin` (BE) và `fix/full-ui-typography-responsive` (FE) với phần code của Thạch, Hiền, Nam.
- [ ] Điền `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` vào secret môi trường đích nếu bật Google Sign-In live.
- [ ] Thay `Mailpit` (`mailpit:1025`) bằng dịch vụ SMTP production (SES/Resend/SendGrid/Brevo) qua `SMTP_*`.
- [ ] Cấu hình `CLOUDINARY_*` (hoặc persistent shared volume nếu single-instance) cho K05 avatar production.
- [ ] Cấu hình `FRONTEND_ORIGIN` / `ALLOWED_ORIGINS` khớp domain HTTPS thực tế trên Render / Vercel / Neon trước khi release.
