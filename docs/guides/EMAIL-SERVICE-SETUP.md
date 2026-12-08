# Hướng Dẫn Cấu Hình Dịch Vụ Email (K03 — Quên & Đặt Lại Mật Khẩu)

## 1. Cơ chế bảo mật & Template đã triển khai

- **Service**: `services/identity-service/src/services/mail-service.js`
- **Database**: `services/identity-service/db/migrations/004_password_reset_and_avatar.sql` (`identity.password_reset_tokens`)
- **Frontend**: `/forgot-password`, `/reset-password`

### Quy trình & Bảo vệ
1. `POST /api/v1/auth/forgot-password`:
   - Giới hạn tần suất (`<= 5 req / 15 phút` theo IP/route).
   - Sinh token ngẫu nhiên CSPRNG 32 bytes (mã hóa `base64url`), **chỉ lưu SHA-256 `token_hash`** trong PostgreSQL, TTL 15 phút (`PASSWORD_RESET_TTL_MINUTES`), dùng một lần (`used_at`).
   - Không ghi token/link ra log ứng dụng, phản hồi đồng nhất tránh dò email (`email enumeration`).
   - Nếu chưa cấu hình SMTP (`SMTP_HOST` / `SMTP_FROM` trống), trả trung thực `503 EMAIL_SERVICE_NOT_CONFIGURED`.
2. `POST /api/v1/auth/reset-password`:
   - Xác minh token hash chưa hết hạn và chưa sử dụng trong transaction, cập nhật `password_hash`, tăng `session_version` thu hồi mọi phiên cũ trên cả **Identity, Booking và Notification (HTTP + WS)**.
3. Email gửi ra gồm đủ **HTML có thương hiệu CloudStay Hospitality** và **Plain-text fallback** dẫn về `${FRONTEND_ORIGIN}/reset-password?token=<token>`.

---

## 2. Chạy Local Với Mailpit (Đã Tích Hợp Sẵn Trong `compose.local.yaml`)

Trong `compose.local.yaml`, container **`mailpit`** (`axllent/mailpit`) đã được gắn sẵn:
- **Web UI kiểm tra email local**: `http://127.0.0.1:8025`
- **SMTP nội bộ cho Docker `identity-service`**:
  ```env
  SMTP_HOST=mailpit
  SMTP_PORT=1025
  SMTP_SECURE=false
  SMTP_FROM=no-reply@cloudstay.local
  ```
- Khi chạy Node trực tiếp ngoài Docker (`npm run dev:local`), đặt `SMTP_HOST=127.0.0.1` nếu muốn trỏ vào Mailpit hoặc dùng cấu hình SMTP riêng trong `.env.local`.

---

## 3. Cấu Hình SMTP Thật Cho Staging / Production

Thay `SMTP_*` bằng nhà cung cấp thật (Resend SMTP, Brevo, SendGrid, AWS SES, Gmail App Password…):

```env
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=apikey-or-smtp-user
SMTP_PASS=your-smtp-secret
SMTP_FROM="CloudStay <no-reply@your-domain.com>"
PASSWORD_RESET_TTL_MINUTES=15
```
