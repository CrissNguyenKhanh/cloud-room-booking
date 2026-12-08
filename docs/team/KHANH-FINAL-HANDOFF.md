# TÀI LIỆU BÀN GIAO TỔNG THỂ MODULE KHÁNH (PHASE 5 — PRE-MERGE)

- **Phạm vi**: Platform & Administration (`K01–K20`, sheet `04 Khanh`) — chủ động tạm hoãn kích hoạt `K02` (Google Login — code đã vô hiệu hóa an toàn khi chưa cấu hình), `K10` (AI) và `K11` (Recommendation) trong Baseline Release.
- **Backend**: `D:\aecloud\cloud-room-booking` (`feat/platform-rbac-admin`)
- **Frontend**: `D:\aecloud\MiroCloudFE` (`fix/full-ui-typography-responsive`)
- **Báo cáo đi kèm**: [KHANH-PHASE5-FINAL-REPORT.md](../reports/KHANH-PHASE5-FINAL-REPORT.md) | [KHANH-K01-K20-COMPLETION-MATRIX.md](../reports/KHANH-K01-K20-COMPLETION-MATRIX.md) | [KHANH-PRE-MERGE-CHECKLIST.md](../reports/KHANH-PRE-MERGE-CHECKLIST.md)

---

## 1. Hạ Tầng Services, Cổng & Hướng Dẫn Chạy Fullstack Local

| Thành phần | URL / Cổng Local | Vai trò |
| :--- | :--- | :--- |
| Frontend (`MiroCloudFE`) | `http://localhost:5173` | React SPA (`VITE_USE_MOCK_API=false` trong `.env.development.local`) |
| `identity-service` | `http://localhost:3001` + `ws://localhost:3001/ws/support` | Auth, OAuth K02, Reset Password K03, Avatar K05, RBAC, Admin, Support/Live Chat K12–K14, FAQ/CMS K17, Settings K18 |
| `booking-service` | `http://localhost:3002` | Phòng, Đặt phòng, Thanh toán, Media, Đánh giá (đã nối live `session_version`) |
| `notification-service` | `http://localhost:3003` + `ws://localhost:3003/ws` | Notification Center K15 & Realtime WebSocket K16 (đã nối live `session_version`) |
| PostgreSQL 17 Docker | `127.0.0.1:5434` | Schema `identity`, `booking`, `notification` (volume `postgres-data`) |
| Mailpit Local SMTP + UI | `http://127.0.0.1:8025` (UI) / `mailpit:1025` (SMTP) | Hộp thư kiểm thử Quên mật khẩu K03 |

### Lệnh khởi chạy nhanh

```powershell
# 1. Backend Docker Stack (không xóa volume -v)
cd D:\aecloud\cloud-room-booking
docker compose --env-file .env.docker.local -f compose.local.yaml up -d --build

# 2. Frontend Real API Mode
cd D:\aecloud\MiroCloudFE
npm run dev

# 3. Kiểm thử Backend & Frontend
cd D:\aecloud\cloud-room-booking
npm run check && npm test

cd D:\aecloud\MiroCloudFE
npx vitest run --maxWorkers=2
npm run build
```

> **Lưu ý hiệu năng Windows**: Khi chạy `vitest` cùng lúc với Docker trên Windows, hãy chạy `npx vitest run --maxWorkers=2` (hoặc tạm dừng Docker bằng `docker compose ... stop` — **không dùng `-v`**) để tránh tràn CPU gây timeout jsdom.

---

## 2. Tài Khoản Test Chính Xác Theo Chế Độ Chạy

> **CẢNH BÁO QUAN TRỌNG**: Các tài khoản `@cloudstay.vn` trong dữ liệu mẫu Frontend **chỉ hoạt động khi bật Mock Mode** (`VITE_USE_MOCK_API=true`). Khi chạy **Real API Mode với Docker PostgreSQL local** (`VITE_USE_MOCK_API=false`), bắt buộc đăng nhập bằng các tài khoản `.cloudstay.local` đã seed vào DB dưới đây:

| Vai trò (`role`) | Email đăng nhập (Real PostgreSQL Local) | Mật khẩu | Cổng mặc định sau login | Quyền trọng tâm |
| :--- | :--- | :--- | :--- | :--- |
| `ADMIN` | `admin@cloudstay.local` | `LocalAdminPass123!` | `/admin` | Toàn quyền Platform (`/admin/*`), khóa user, đổi role, FAQ CMS, Settings |
| `MANAGER` | `manager@cloudstay.local` | `LocalManagerPass123!` | `/management` | Dashboard quản lý, phòng, media, kiểm duyệt đánh giá, Support Inbox (bị chặn `/admin`) |
| `RECEPTIONIST` | `receptionist@cloudstay.local` | `LocalReceptPass123!` | `/operations/reception` | Nghiệp vụ lễ tân & thông báo (bị chặn `/admin`) |
| `HOUSEKEEPING` | `housekeeping@cloudstay.local` | `LocalHousePass123!` | `/operations/housekeeping` | Nghiệp vụ buồng phòng (bị chặn `/admin`) |
| `SUPPORT` | `support@cloudstay.local` | `LocalSupportPass123!` | `/support` | Support Center + Live Chat Inbox realtime (`claim`, `reply`, `resolve`), xem `/help` |
| `CUSTOMER` (1) | `customer1@cloudstay.local` | `LocalCust1Pass123!` | `/` | Đặt phòng, hồ sơ `/account`, upload/xóa avatar, Ticket `/account/support`, Live Chat Widget |
| `CUSTOMER` (2) | `customer2@cloudstay.local` | `LocalCust2Pass123!` | `/` | Kiểm thử ownership / cô lập dữ liệu (IDOR check giữa 2 khách hàng) |

*(Ngoài ra trong lần E2E Browser Phase 5 đã tạo thêm tài khoản test `e2e.p5.1796649198568@cloudstay.local` với mật khẩu `BrowserReset789!`.)*

---

## 3. Contract & Tài Nguyên Dùng Chung Cho Thạch / Hiền / Nam

1. **Identity & Cross-Service Session Verification**:
   - Đã hoàn thiện `identityClient` ở `booking-service` và `sessionVerifier` (`IDENTITY_SERVICE_URL`) ở `notification-service` (`HTTP` + `/ws`). Khi mật khẩu/role/trạng thái thay đổi, token cũ bị thu hồi đồng bộ trên cả 3 service.
2. **Đánh Số Migration Mới**:
   - `identity-service`: đã đến `006_live_chat.sql` -> migration tiếp theo bắt đầu từ **`007+`**.
   - `booking-service`: giữ nguyên `005_reviews.sql` -> migration tiếp theo từ **`006+`**.
   - `notification-service`: giữ nguyên `003_notification_indexes.sql` -> migration tiếp theo từ **`004+`**.
3. **Đa Ngôn Ngữ (`i18next`) & Formatter**:
   - Đọc [I18N-GUIDE.md](../guides/I18N-GUIDE.md): khi bổ sung UI cho Booking / Operations / Management, thêm namespace JSON mới song song ở `src/i18n/locales/vi/` và `en/` rồi đăng ký trong `src/i18n/index.js`; test tự động `Phase5Features.test.jsx` sẽ bắt ngay lỗi lệch key `vi/en`.
4. **Live Chat & Support Inbox**:
   - Đọc [LIVE-CHAT-INTEGRATION.md](../guides/LIVE-CHAT-INTEGRATION.md): WebSocket `/ws/support` dùng chung `identity.support_tickets` (`channel = 'LIVE_CHAT'`), `supportSocket.js`, sự kiện DOM custom (`cloudstay:support-message`, `cloudstay:support-ticket-updated`, `cloudstay:support-unread-changed`).
5. **Tích hợp Google OAuth / SMTP / Cloudinary**:
   - Xem [GOOGLE-OAUTH-SETUP.md](../guides/GOOGLE-OAUTH-SETUP.md), [EMAIL-SERVICE-SETUP.md](../guides/EMAIL-SERVICE-SETUP.md), [AVATAR-STORAGE-SETUP.md](../guides/AVATAR-STORAGE-SETUP.md), [DEPLOYMENT-READINESS.md](../guides/DEPLOYMENT-READINESS.md).

---

## 4. Điểm Dễ Conflict Khi Merge & Quy Trình Đề xuất

- **Backend**: Phần lớn code mới nằm gọn trong `services/identity-service/` và `docs/`. Cần chú ý review nhẹ các file middleware wireup dùng chung ở `services/booking-service/src/{app.js,middleware/auth.js,routes/index.js}` và `services/notification-service/src/{app.js,config/env.js,middleware/auth.js,realtime/notification-websocket.js,routes/index.js}`.
- **Frontend**: File shared dễ chạm với nhóm gồm `src/App.jsx`, `src/api/http/mapping.js`, `src/api/mock/mockAdapter.js`, `src/layouts/AdminLayout.jsx`, `src/components/common/Header.jsx`, `src/main.jsx`.
- **Thứ tự thao tác Git của Lead**: Rà kỹ mục loại trừ (`psql`, `ui-*.patch`, `ui-dialog-hook-review.txt`, `.env*`, `dist/`) trong [KHANH-PRE-MERGE-CHECKLIST.md](../reports/KHANH-PRE-MERGE-CHECKLIST.md) -> Merge Backend trước -> Merge Frontend sau.
