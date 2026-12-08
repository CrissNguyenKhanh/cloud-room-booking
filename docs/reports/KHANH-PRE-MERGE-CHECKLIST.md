# CHECKLIST PRE-MERGE — MODULE KHÁNH (PHASE 5)

- **Backend Repo**: `D:\aecloud\cloud-room-booking` (`feat/platform-rbac-admin`)
- **Frontend Repo**: `D:\aecloud\MiroCloudFE` (`fix/full-ui-typography-responsive`)
- **Trạng thái khuyến nghị**: **READY FOR MERGE** *(với 3 lưu ý cấu hình & vệ sinh file bên dưới; không đụng nghiệp vụ Thạch / Hiền / Nam; chỉ tạm hoãn K10 & K11).*

---

## 1. Phạm Vi & Không Gây Xung Đột Nghiệp Vụ Nhóm

- [x] **Tạm hoãn chính thức `K02` (Google Login — đã vô hiệu hóa an toàn khi chưa cấu hình), `K10` & `K11` (AI / Recommendation)**: Không chứa code AI giả và không chặn flow đăng nhập thường khi thiếu Google OAuth credentials.
- [x] **Không sửa nghiệp vụ của Thạch / Hiền / Nam**: Phòng/Media/Booking/Payment/Reviews/Reception/Housekeeping giữ nguyên toàn bộ contract và logic.
- [x] **Shared security hardening kiểm soát an toàn**:
  - `services/booking-service`: `src/app.js`, `src/middleware/auth.js`, `src/routes/index.js`, `tests/rbac-compatibility.test.js` — chỉ truyền `identityClient` để kiểm tra `session_version` & `status` live tại non-test env (`68/68` test PASS).
  - `services/notification-service`: `src/app.js`, `src/config/env.js`, `src/middleware/auth.js`, `src/realtime/notification-websocket.js`, `src/routes/index.js`, `tests/session-hardening.test.js` — kiểm tra `session_version` live trên cả HTTP và `/ws` (`54/54` test PASS).

---

## 2. Kiểm Tra Database & Migrations

- [x] Chuỗi migration `identity-service` giữ nguyên thứ tự sạch từ `001` -> `006`:
  - `001_create_identity_schema.sql`
  - `002_rbac_profile_session.sql`
  - `003_support_and_cms.sql`
  - `004_password_reset_and_avatar.sql`
  - `005_google_oauth.sql`
  - `006_live_chat.sql`
- [x] `booking-service` (`001`–`005`) và `notification-service` (`001`–`003`) nguyên vẹn.
- [x] Đã kiểm chứng chạy nâng cấp trực tiếp trên volume `postgres-data` đang có lẫn chạy từ đầu trên DB trống `cloudstay_clean_verify`.
- [x] Volume `postgres-data` và `avatar-data` vẫn an toàn, không reset hay xóa dữ liệu.

---

## 3. Kiểm Tra Bảo Mật & Chống Lỗ Hổng

- [x] **Cross-service Session Revocation**: Đổi mật khẩu, reset mật khẩu, đổi vai trò hoặc khóa user lập tức vô hiệu hóa JWT cũ (`401`/`1008`) trên `:3001`, `:3002`, `:3003` HTTP & `/ws`.
- [x] **Password Reset Token Hygiene**: CSPRNG 32B -> lưu SHA-256 `token_hash`, TTL 15 phút, dùng 1 lần (`used_at`), rate-limit `<= 5/15m`, chống account enumeration, không ghi plaintext token vào log.
- [x] **Avatar Upload Security**: Kiểm tra MIME + magic bytes (`JPEG`, `PNG`, `WebP`), giới hạn `2 MB`, chặn SVG/executable (`415`), regex nghiêm ngặt cho `GET /api/v1/avatars/:fileKey` (`CORP: cross-origin`, `nosniff`), dọn file rác tự động khi thay/xóa.
- [x] **Google OAuth Hardening (`K02`)**: Ký HMAC-SHA256 `state` + `client_nonce`, chỉ auto-register `CUSTOMER`, chặn auto-link vào tài khoản nội bộ (`403 PRIVILEGED_OAUTH_BLOCKED`), chặn trùng email khác Google `sub` (`409`), chặn user bị khóa (`403`).
- [x] **WebSocket & Support ACL (`K12`, `K13`, `K16`)**: Bắt buộc `AUTH` trong 5s (`1008`), check `Origin`, kiểm tra ownership / `SUPPORT_MANAGE` trước khi `JOIN_TICKET` hoặc đẩy sự kiện, dedup tin nhắn bằng `client_message_id`, chống spam `429`.
- [x] **Admin Guard**: Cấm tự khóa bản thân và cấm khóa `ADMIN` cuối cùng (`409`).
- [x] **Secrets Hygiene**: Không hardcode password/API key/Google Secret/Cloudinary Secret trong code; mẫu cấu hình đặt ở `.env.example` & `.env.local.example`.

---

## 4. Kiểm Tra Build, Automated Tests & Runtime E2E

- [x] Backend `npm run check`: **PASS** (exit `0`).
- [x] Backend `npm test`: **PASS `160 / 160`** (`38 + 68 + 54`).
- [x] Frontend `npx vitest run --maxWorkers=2`: **PASS `34 / 34` files, `159 / 159` tests**.
- [x] Frontend `npm run build`: **PASS** (`1846 modules`, `11.60s`).
- [x] Docker Stack (`compose.local.yaml`): 5/5 container UP & healthy (`:3001`, `:3002`, `:3003`, `:5434`, `:8025`).
- [x] Browser E2E trên PostgreSQL thật (`VITE_USE_MOCK_API=false`): **PASS 5/5 luồng**, `0` lỗi console, zero tràn ngang `360px` & `1440px`, 2-tab Live Chat Customer <-> Support realtime & persist sau reload.

---

## 5. Vệ Sinh Git & Danh Sách Loại Trừ Bắt Buộc Trước Khi Commit

> **Không chạy lệnh ghi Git tự động**. Người phụ trách merge thực hiện `git status` kiểm tra kỹ các mục sau:

### A. Backend (`D:\aecloud\cloud-room-booking`, nhánh `feat/platform-rbac-admin`)
- **ĐƯỢC phép `git add` & commit**:
  - `.env.example`, `.env.local.example`, `compose.local.yaml`
  - `services/identity-service/**` (`Dockerfile`, `package*.json`, `db/migrations/003..006`, `src/**`, `tests/**`)
  - `services/booking-service/src/**`, `services/booking-service/tests/rbac-compatibility.test.js`
  - `services/notification-service/src/**`, `services/notification-service/tests/session-hardening.test.js`
  - `docs/**`
- **TUYỆT ĐỐI KHÔNG commit**:
  - `psql` (file rác `0 byte` untracked ở thư mục gốc repo)
  - `.env`, `.env.local`, `.env.docker.local`, `services/*/.env`, `node_modules/`, thư mục runtime avatar nếu có.

### B. Frontend (`D:\aecloud\MiroCloudFE`, nhánh `fix/full-ui-typography-responsive`)
- **ĐƯỢC phép `git add` & commit**:
  - `package.json`, `package-lock.json`, `src/**`, `docs/**`
  - `.env.example` đã được khôi phục về `VITE_USE_MOCK_API=false` khớp `origin/main` để production không mặc định sử dụng Mock API ngoài ý muốn.
- **TUYỆT ĐỐI KHÔNG commit**:
  - `ui-dialog-hook-review.txt`
  - `ui-full-review.patch`
  - `ui-review.patch`
  - `.env.local`, `.env.development.local`, `dist/`, `node_modules/`.

---

## 6. Biến Môi Trường Cần Bổ Sung Khi Lên Staging / Production

| Hạng mục | Biến môi trường cần có | Nếu chưa cấu hình |
| :--- | :--- | :--- |
| Google Sign-In (`K02`) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | API trả `503 GOOGLE_OAUTH_NOT_CONFIGURED` an toàn; nút Google báo chưa kích hoạt |
| Email Reset (`K03`) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` *(local đã có sẵn `mailpit`)* | Local dùng Mailpit `:8025`; Cloud thiếu `SMTP_*` trả `503 EMAIL_SERVICE_NOT_CONFIGURED` |
| Avatar Storage (`K05`) | `AVATAR_STORAGE_DRIVER=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Local dùng persistent volume `avatar-data`; multi-instance Cloud cần Cloudinary |
| Kết nối & CORS (`K20`) | `FRONTEND_ORIGIN`, `PUBLIC_IDENTITY_URL`, `IDENTITY_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `ALLOWED_ORIGINS` | Từ chối CORS/Origin nếu domain không khớp |

---

## 7. Thứ Tự Commit, Push, Merge & Kế Hoạch Rollback

1. **Bước 1 — Backend trước (`cloud-room-booking`)**:
   ```powershell
   git status
   # Đảm bảo KHÔNG add psql và KHÔNG add .env* cục bộ
   git add .env.example .env.local.example compose.local.yaml services docs
   git commit -m "feat(platform): complete K02/K03/K05/K12/K19/K20 prep and cross-service session hardening"
   git push -u origin feat/platform-rbac-admin
   ```
   Tạo PR vào nhánh tích hợp chính -> chạy CI `npm run check && npm test` -> **Merge Backend trước**.
2. **Bước 2 — Frontend sau (`MiroCloudFE`)**:
   ```powershell
   git status
   # Kiểm tra lại .env.example (VITE_USE_MOCK_API=false nếu deploy thật)
   # KHÔNG add ui-*.patch, ui-dialog-hook-review.txt, .env*.local, dist
   git add package.json package-lock.json src docs
   git commit -m "feat(platform): complete Google OAuth UI, Live Chat K12, VI/EN i18n K19, responsive QA"
   git push -u origin fix/full-ui-typography-responsive
   ```
   Tạo PR -> xử lý conflict (nếu có tại `src/App.jsx`, `src/api/http/mapping.js`, `src/api/mock/mockAdapter.js`, `src/layouts/AdminLayout.jsx`) -> chạy `npx vitest run --maxWorkers=2 && npm run build` -> **Merge Frontend**.
3. **Kế hoạch Rollback**:
   - Nếu gặp sự cố sau merge ở tầng code: `git revert -m 1 <merge-commit-sha>` trên nhánh tích hợp chính (do các migration `003`–`006` chỉ dùng `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` / nullable `password_hash`, backward-compatible với schema `001`–`002`).
   - Không chạy `DROP TABLE` trên PostgreSQL đang có dữ liệu; chỉ restore từ snapshot DB nếu cần lùi dữ liệu.
