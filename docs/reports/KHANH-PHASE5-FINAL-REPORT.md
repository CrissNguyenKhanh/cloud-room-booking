# CLOUDSTAY 2.0 — BÁO CÁO NGHIỆM THU HOÀN THIỆN PHASE 5 (KHÁNH)

- **Phạm vi**: Phân hệ **Platform & Administration** — thành viên **Khánh** (`K01–K20`, sheet `04 Khanh`).
- **Repository & Nhánh làm việc** *(working tree local, chưa commit/push/merge)*:
  - Backend: `D:\aecloud\cloud-room-booking` — nhánh `feat/platform-rbac-admin`
  - Frontend: `D:\aecloud\MiroCloudFE` — nhánh `fix/full-ui-typography-responsive`
- **Tài liệu liên quan**:
  - Ma trận nghiệm thu: [KHANH-K01-K20-COMPLETION-MATRIX.md](./KHANH-K01-K20-COMPLETION-MATRIX.md)
  - Checklist Pre-Merge: [KHANH-PRE-MERGE-CHECKLIST.md](./KHANH-PRE-MERGE-CHECKLIST.md)
  - Bàn giao nhóm: [KHANH-FINAL-HANDOFF.md](../team/KHANH-FINAL-HANDOFF.md)
  - Bộ 6 hướng dẫn kỹ thuật: [GOOGLE-OAUTH-SETUP.md](../guides/GOOGLE-OAUTH-SETUP.md), [EMAIL-SERVICE-SETUP.md](../guides/EMAIL-SERVICE-SETUP.md), [AVATAR-STORAGE-SETUP.md](../guides/AVATAR-STORAGE-SETUP.md), [LIVE-CHAT-INTEGRATION.md](../guides/LIVE-CHAT-INTEGRATION.md), [I18N-GUIDE.md](../guides/I18N-GUIDE.md), [DEPLOYMENT-READINESS.md](../guides/DEPLOYMENT-READINESS.md).

---

## 1. Kết Quả Audit Phase 5.0 & Quy Tắc Thực Thi

1. **Giới hạn về file Excel gốc**: `CloudStay_2.0_Phan_cong_nhom.xlsx` không có mặt trong cây thư mục `D:\aecloud`; mọi đối chiếu tên nhiệm vụ `K01–K20` và mức độ `P0–P2` dựa trực tiếp vào bộ tài liệu Phase 3–4 đã đối chiếu trước đó ([KHANH-PHASE3-PROGRESS-REPORT.md](./KHANH-PHASE3-PROGRESS-REPORT.md), [KHANH-FINAL-ACCEPTANCE-REPORT.md](./KHANH-FINAL-ACCEPTANCE-REPORT.md)) kết hợp kiểm tra mã nguồn và runtime thực tế.
2. **Bảo toàn tuyệt đối phần việc của Thạch, Hiền, Nam**: Không sửa nghiệp vụ Booking, Payment, Room Media, Reviews hay Operations. Riêng tầng **bảo mật xác thực dùng chung** tại `booking-service` và `notification-service` chỉ nối thêm kiểm tra `session_version` + `status` live sang `identity-service` (`identityClient` / `sessionVerifier`) với khả năng tương thích ngược đầy đủ (`68/68` và `54/54` tests PASS).
3. **Bảo toàn dữ liệu & môi trường**: Không xóa PostgreSQL Docker volume (`postgres-data`, `avatar-data`), không đụng Neon production, không tạo/chuyển branch hay chạy lệnh ghi Git.

---

## 2. Các Hạng Mục Đã Hoàn Thiện Ở Phase 5

### 2.1. K02 — Google OAuth 2.0 / OpenID Connect
- **Backend (`services/identity-service`)**:
  - Thêm migration [005_google_oauth.sql](../../services/identity-service/db/migrations/005_google_oauth.sql) (`identity.oauth_identities`, `password_hash` nullable, `auth_provider`).
  - Triển khai [google-oauth.js](../../services/identity-service/src/services/google-oauth.js) (`google-auth-library`), `authenticateGoogleIdentity` trong `user-repository.js`, và các endpoint `GET /api/v1/auth/google/status`, `GET /api/v1/auth/google/url`, `POST /api/v1/auth/google/callback`, `POST /api/v1/auth/google`.
  - Áp dụng đầy đủ lớp bảo vệ: state ký HMAC-SHA256 dùng một lần (`client_nonce`), xác minh `iss` / `aud` / `exp` / `email_verified === true`, chỉ auto-register role `CUSTOMER`, trả `403 PRIVILEGED_OAUTH_BLOCKED` nếu email thuộc role nội bộ (`ADMIN`, `MANAGER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`), `409 OAUTH_ACCOUNT_CONFLICT` nếu email gắn Google `sub` khác, `403 ACCOUNT_LOCKED` nếu tài khoản bị khóa, và `503 GOOGLE_OAUTH_NOT_CONFIGURED` trung thực khi chưa cấp credential.
- **Frontend (`MiroCloudFE`)**:
  - Tạo `GoogleAuthButton.jsx` (tích hợp `/login` và `/register`, trạng thái loading/disabled/error), `GoogleCallbackPage.jsx` (`/auth/google/callback`), hỗ trợ `sessionStorage` lưu redirect + `client_nonce`.
- **Trạng thái thực tế (Baseline Release)**: **Chủ động tạm hoãn kích hoạt live cùng `K10` & `K11` theo chỉ thị của Leader**; toàn bộ luồng code, API contract và unit/integration test đã hoàn chỉnh, tự động vô hiệu hóa nút đăng nhập Google (`disabled` + `503 GOOGLE_OAUTH_NOT_CONFIGURED`) khi chưa cấu hình `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (xem [GOOGLE-OAUTH-SETUP.md](../guides/GOOGLE-OAUTH-SETUP.md)).

### 2.2. K03 — Hoàn Thiện Quên & Đặt Lại Mật Khẩu Với Mailpit + Template Thương Hiệu
- Nâng cấp [mail-service.js](../../services/identity-service/src/services/mail-service.js) tạo email HTML + plain-text theo bộ nhận diện CloudStay Hospitality, dẫn liên kết trực tiếp tới `${FRONTEND_ORIGIN}/reset-password?token=...`.
- Bổ sung dịch vụ `mailpit` (`axllent/mailpit`) vào [compose.local.yaml](../../compose.local.yaml) (`127.0.0.1:8025` UI / `mailpit:1025` SMTP) để chấm dứt trạng thái `503 EMAIL_SERVICE_NOT_CONFIGURED` trong môi trường test local.
- Kiểm thử E2E thực tế trên API + Chrome: gửi yêu cầu quên mật khẩu -> mở hộp thư thật trên Mailpit `:8025` -> mở link reset -> đặt mật khẩu mới `BrowserReset789!` -> xác minh token không thể tái sử dụng (`400`) -> đăng nhập mật khẩu mới -> xác minh JWT cũ bị từ chối trên cả `:3001`, `:3002`, `:3003`.

### 2.3. K05 — Lưu Trữ Ảnh Đại Diện Bền Vững & Dọn Rác Tự Động
- Tái cấu trúc [avatar-storage.js](../../services/identity-service/src/services/avatar-storage.js) thành Adapter Kép (`AVATAR_STORAGE_DRIVER=auto|cloudinary|local|none`): ưu tiên Cloudinary khi có credential và tự chuyển sang **Local Persistent Storage Adapter** (`avatar-data` mount `/app/storage/avatars` trong Docker) tại local.
- Bổ sung endpoint `GET /api/v1/avatars/:fileKey` kiểm soát chặt tên tệp `^[a-f0-9-]+_[a-f0-9]+\.(jpg|png|webp)$`, đặt header `X-Content-Type-Options: nosniff` và `Cross-Origin-Resource-Policy: cross-origin`.
- Triển khai **Orphan Cleanup** khi người dùng thay ảnh mới, đổi sang URL ngoài hoặc xóa ảnh đại diện (`DELETE /api/v1/users/me/avatar`), dọn tệp cũ sau khi DB commit thành công.
- Kiểm thử Chrome E2E thật: file SVG bị từ chối trước/sau, file PNG thật hiển thị và persist sau `F5`, thay ảnh xóa tệp cũ (endpoint file cũ trả `404`), xóa avatar trả DB về `null` và UI về chữ viết tắt.

### 2.4. K12 — Live Chat Thời Gian Thực Tích Hợp Support Center
- **Backend (`services/identity-service`)**:
  - Thêm migration [006_live_chat.sql](../../services/identity-service/db/migrations/006_live_chat.sql) mở rộng `identity.support_tickets` (`channel`, `last_message_at`), `support_ticket_messages` (`client_message_id` + unique index chống gửi trùng) và bảng `support_ticket_reads`.
  - Tạo [support-websocket.js](../../services/identity-service/src/realtime/support-websocket.js) mở `ws://<host>:3001/ws/support` bắt buộc `AUTH` trong 5s (`verifyJwtTokenAndSession`), kiểm tra `Origin`, kiểm soát quyền `JOIN_TICKET` theo ownership/`SUPPORT_MANAGE`, `SEND_MESSAGE` dùng chung service có burst rate limit (`12 tin / 10s -> 429`), `MARK_READ`, và đẩy `MISSED_MESSAGES` khi reconnect theo tham số `after`.
  - Mở rộng REST: lọc `channel`, `unread_only`, `GET /api/v1/support/unread-count`, `GET /api/v1/support/tickets/:id/messages?after=...`, `POST /api/v1/support/tickets/:id/read`.
- **Frontend (`MiroCloudFE`)**:
  - Tạo `src/realtime/supportSocket.js` (auto-reconnect backoff, tự join lại room + đồng bộ tin bị lỡ) và `LiveChatWidget.jsx` gắn tại `MainLayout.jsx` (Guest nhận CTA đăng nhập/FAQ; Customer gửi/nhận tin realtime có trạng thái `Đang gửi / Đã gửi / Gửi lại`, tự fallback REST khi WS rớt).
  - Nâng cấp `SupportManagementView.jsx` & `TicketDetailDrawer.jsx` cho nhân viên Support/Admin lọc `Live Chat / Ticket` và xem tin chưa đọc theo thời gian thực.
- **Kiểm thử 2 trình duyệt độc lập (Customer <-> Support)**: Đã chứng minh hai phiên khác nhau gửi/nhận tin nhắn tức thì hai chiều, cập nhật badge chưa đọc và giữ nguyên lịch sử từ PostgreSQL sau reload.

### 2.5. K19 — Đa Ngôn Ngữ VI / EN Toàn Diện
- Cài đặt `i18next` (`^27.2.11`) + `react-i18next` (`^18.0.3`), bọc `<I18nextProvider>` trong `src/main.jsx`.
- Tổ chức 5 namespace JSON đối xứng 100% giữa `vi` và `en`: `common`, `auth`, `account`, `support`, `admin` tại `src/i18n/locales/{vi,en}/` cùng bộ format ngày/giờ/tiền tệ `src/i18n/format.js`.
- Gắn `LanguageSwitcher.jsx` tại cả `Header.jsx` (cổng public) và `DashboardLayout.jsx` (cổng quản trị/vận hành); lưu `localStorage` (`cloudstay.language.v1`) và đồng bộ `PATCH /api/v1/users/me` (`preferredLanguage`) khi đã đăng nhập.
- Đồng bộ `resolveApiErrorMessage` (`src/api/errors.js`) và toàn bộ trang Auth, Account, Help Center, Support, Live Chat, Admin Portal sang i18n, kèm test parity trong `Phase5Features.test.jsx`.

### 2.6. Bảo Mật Liên Service & UI/UX Responsive (Phases 5.7 & 5.8)
- **Cross-service Session Revocation**: Đã vá lỗ hổng từ Phase 4 bằng cách nối kiểm tra live `identity-service` (`/internal/v1/users/:id/status`) vào cả:
  - `services/booking-service`: truyền `identityClient` vào `createRoutes` -> `authMiddleware` kiểm tra `session_version` & `status` ở môi trường non-test.
  - `services/notification-service`: bổ sung `IDENTITY_SERVICE_URL`, `sessionVerifier` cho HTTP routes lẫn WebSocket `/ws`.
  - Xác minh thực tế ngay trên Docker local (`verify_live_phase5_api.mjs`): sau khi đặt lại mật khẩu, JWT cũ bị từ chối đồng thời trên `:3001`, `:3002/api/v1/bookings/me` (`401`), `:3003/api/v1/notifications` (`401`) và WebSocket `:3003/ws` (`1008`).
- **Lỗi UI/Test phát hiện & đã sửa trong Phase 5**:
  1. Panel `LiveChatWidget` trên màn hình `360px` từng lệch nhẹ biên trái 3px (`x = -3px`) -> đã sửa `@media (max-width: 480px)` trong `MiroCloudFE/src/styles/platform.css` (`left: 12px; right: 12px; width: 100%; max-width: 380px`).
  2. Assertion regex cũ trong `AccountPages.test.jsx` (dòng 102) sau khi đồng bộ chuỗi i18n preview avatar -> đã sửa thành `/Đang xem trước: avatar\.png/i`.
  3. Vitest mặc định trên Windows gặp tranh chấp CPU khi tạo 34 jsdom worker song song trong lúc Docker chạy nền -> chạy với `--maxWorkers=2` hoàn tất toàn bộ `34/34` file mượt mà.

---

## 3. Kết Quả Kiểm Thử & Build Đã Xác Minh Sau Lần Sửa Code Cuối

| Hạng mục kiểm thử | Lệnh / Công cụ | Kết quả thực tế |
| :--- | :--- | :--- |
| Backend Syntax Check | `npm run check` (`cloud-room-booking`) | **PASS** (exit `0` cho cả `identity-service`, `booking-service`, `notification-service`) |
| Backend Unit & Integration | `npm test` (`cloud-room-booking`) | **PASS `160 / 160`** (`0` fail, `0` skipped): Identity `38/38`, Booking `68/68`, Notification `54/54` |
| Clean-DB Migration Check | Migration `001`–`006` / `001`–`005` / `001`–`003` trên DB cô lập `cloudstay_clean_verify` | **PASS** (sau khi xác minh đã xóa DB tạm, giữ nguyên `postgres-data`) |
| Frontend Vitest Suite | `npx vitest run --maxWorkers=2` (`MiroCloudFE`) | **PASS `34 / 34` files, `159 / 159` tests** (`0` fail, `0` skipped; đã chạy sau edit cuối ở `platform.css`) |
| Frontend Production Build | `npm run build` (`vite build`, `MiroCloudFE`) | **PASS** (`1846 modules transformed`, `11.60s`, output `dist/assets/index-CwxlSIz6.js` `842.84 kB`) |
| Docker Stack Healthcheck | `compose.local.yaml ps` + HTTP `/health` | **PASS 5/5 containers healthy**: `:3001`, `:3002`, `:3003`, `:8025` trả `200`, Postgres `:5434` healthy |
| Live API / WS / Mailpit / Disk E2E | Node E2E verification against `:3001/:3002/:3003/:8025` | **PASS**: K02 honest `503`, K03 Mailpit reset + token reuse `400` + cross-service `401`/`1008`, K05 SVG reject `415` + PNG upload/CORP/orphan cleanup/delete, K12 `/ws/support` ACL + dedup + `MARK_READ` |
| Live Chromium Browser E2E | `http://localhost:5173/` (`VITE_USE_MOCK_API=false`) + `http://127.0.0.1:8025` | **PASS 5/5 luồng**, `0` console error, `7/7` routes `/admin/*` trả `200`, chặn `CUSTOMER` `/admin -> /forbidden`, desktop `1440px` & mobile `360px` `scrollDelta = 0px`, 2 tab Live Chat Customer <-> Support realtime + persist |

---

## 4. Kết Luận Mức Độ Sẵn Sàng

- Trong Baseline Release này, **`K02` (Google Login), `K10` (AI Hotel Assistant), và `K11` (AI Recommendation)** được **chủ động tạm hoãn kích hoạt** theo chỉ thị của Leader (trong đó `K02` đã có sẵn mã nguồn và được vô hiệu hóa an toàn khi chưa cấu hình).
- Toàn bộ **16 đầu việc chức năng còn lại (`K01`, `K03–K09`, `K12–K19`)** đạt **`DONE`**, đã kiểm thử thực tế không có tính năng giả lập; **`K20`** hoàn tất chuẩn bị kỹ thuật và sẵn sàng chốt mốc `main` cho Khánh trước khi ghép phần việc của Thạch, Hiền, Nam.
- Sẵn sàng để push nhánh và merge PR vào `main` theo [KHANH-PRE-MERGE-CHECKLIST.md](./KHANH-PRE-MERGE-CHECKLIST.md) và [KHANH-FINAL-HANDOFF.md](../team/KHANH-FINAL-HANDOFF.md).
