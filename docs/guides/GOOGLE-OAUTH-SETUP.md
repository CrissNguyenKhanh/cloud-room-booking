# Hướng Dẫn Cấu Hình Đăng Nhập Google (K02 — OAuth 2.0 / OIDC)

## 1. Kiến trúc đã triển khai

- **Backend**: `services/identity-service/src/services/google-oauth.js`, `src/repositories/user-repository.js` (`authenticateGoogleIdentity`), `src/controllers/identity-controller.js`, `db/migrations/005_google_oauth.sql` (`identity.oauth_identities`, `password_hash` nullable, `auth_provider`).
- **Frontend**: `src/components/auth/GoogleAuthButton.jsx`, `src/pages/GoogleCallbackPage.jsx`, route `/auth/google/callback`, `src/api/http/identity.js`.

### Các API đã mở trên Identity Service (`:3001`)
1. `GET /api/v1/auth/google/status` — trả `{ enabled, mode: 'redirect' | null, client_id }` (không lộ secret).
2. `GET /api/v1/auth/google/url?redirect_to=/...&mode=login|register&client_nonce=...` — trả `503 GOOGLE_OAUTH_NOT_CONFIGURED` nếu chưa có `GOOGLE_CLIENT_ID` hoặc `GOOGLE_CLIENT_SECRET`; ngược lại trả URL Google OAuth có HMAC-SHA256 `state` dùng một lần (TTL ngắn, chống CSRF/replay).
3. `POST /api/v1/auth/google/callback` (`{ code, state, client_nonce? }`) — đổi `code` qua `google-auth-library` (`OAuth2Client`), xác thực OIDC ID token (`iss`, `aud`, `exp`, `email_verified === true`), sau đó đăng nhập hoặc tự đăng ký mới vai trò `CUSTOMER`.
4. `POST /api/v1/auth/google` (`{ credential, redirect_to? }`) — hỗ trợ xác thực trực tiếp Google ID Token cùng đầy đủ kiểm tra claim OIDC.

### Quy tắc bảo mật bắt buộc
- Chỉ tự đăng ký vai trò `CUSTOMER`.
- **Chặn auto-link vào tài khoản nội bộ** (`ADMIN`, `MANAGER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT` trả `403 PRIVILEGED_OAUTH_BLOCKED` nếu chưa liên kết thủ công).
- Từ chối email chưa xác thực (`email_verified !== true`), từ chối chiếm quyền khi một email đã gắn với Google `sub` khác (`409 OAUTH_ACCOUNT_CONFLICT`), và từ chối tài khoản đang bị khóa (`403 ACCOUNT_LOCKED`).

---

## 2. Biến Môi Trường Cần Bổ Sung Để Kích Hoạt Live

Cập nhật trong `.env.docker.local` / `.env.local` (hoặc secrets môi trường Production/Staging — **không commit vào Git**):

```env
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:5173/auth/google/callback
```

### Khai báo trên Google Cloud Console
1. Mở **Google Cloud Console -> APIs & Services -> Credentials -> Create OAuth client ID** (Application type: **Web application**).
2. Thêm **Authorized JavaScript origins**:
   - Local: `http://localhost:5173`
   - Production: domain Frontend thực tế (ví dụ `https://cloudstay.example.com`)
3. Thêm **Authorized redirect URIs**:
   - Local: `http://localhost:5173/auth/google/callback`
   - Production: `https://<frontend-domain>/auth/google/callback`
4. Khởi động lại `identity-service` (`docker compose ... up -d --build identity-service` hoặc `npm run dev:local`). Nút **"Tiếp tục với Google"** trên `/login` và `/register` sẽ tự động chuyển sang trạng thái sẵn sàng qua `GET /api/v1/auth/google/status`.
