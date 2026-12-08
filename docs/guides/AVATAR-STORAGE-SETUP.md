# Hướng Dẫn Lưu Trữ Ảnh Đại Diện (K05 — Cloudinary & Local Persistent Adapter)

## 1. Chiến lược Adapter Kép Đã Triển Khai

- **Adapter**: `services/identity-service/src/services/avatar-storage.js`
- **Validator & Routes**: `services/identity-service/src/utils/avatar-image.js`, `src/controllers/identity-controller.js`, `src/config/env.js`
- **Frontend**: `src/features/platform/account/ProfilePage.jsx`, `src/api/http/mapping.js` (`resolveAvatarUrl`), `src/shared/ui/Avatar.jsx`

### Biến cấu hình `AVATAR_STORAGE_DRIVER`
- `auto` *(mặc định)*:
  1. Nếu đủ `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` -> dùng **Cloudinary** (`upload_stream` vào folder `cloudstay/avatars`).
  2. Nếu chưa có Cloudinary nhưng có `AVATAR_LOCAL_DIR` (mặc định trong Docker local là `/app/storage/avatars` gắn named volume `avatar-data`) -> dùng **Local Persistent Disk Adapter** và phát ảnh tại `GET /api/v1/avatars/:fileKey`.
- `cloudinary`: Ép buộc dùng Cloudinary (trả `503 STORAGE_NOT_CONFIGURED` nếu thiếu credential).
- `local`: Ép buộc dùng thư mục disk `AVATAR_LOCAL_DIR`.
- `none`: Tắt upload file, trả `503 STORAGE_NOT_CONFIGURED` (vẫn giữ cập nhật `avatar_url` thủ công nếu người dùng muốn xóa hoặc gắn URL hợp lệ).

---

## 2. Bảo Mật File & Dọn Rác Tự Động

1. **Giới hạn kích thước & Magic Bytes**:
   - Dung lượng tối đa `2 MB` (`AVATAR_MAX_BYTES=2097152`).
   - Kiểm tra đồng thời MIME header và **magic bytes thực tế** (`JPEG`, `PNG`, `WebP`) ở cả Client (`passwordUtils.js`) lẫn Server (`avatar-image.js`).
   - Chặn triệt để SVG và file thực thi (`415 UNSUPPORTED_MEDIA_TYPE`).
2. **Bảo vệ Endpoint Phát Ảnh `GET /api/v1/avatars/:fileKey`**:
   - Khớp tên tệp nghiêm ngặt `^[a-f0-9-]+_[a-f0-9]+\.(jpg|png|webp)$` (loại bỏ `../` path traversal).
   - Đặt header `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin` (cho phép Frontend `:5173` hiển thị ảnh từ `:3001`), và `Cache-Control`.
3. **Orphan Cleanup (Chống rò rỉ dung lượng)**:
   - Khi người dùng thay ảnh mới, chuyển sang URL ngoài, hoặc bấm **"Xóa ảnh đại diện"** (`DELETE /api/v1/users/me/avatar`), adapter tự động xóa tệp/tài nguyên cũ trên disk hoặc Cloudinary dựa theo `avatar_public_id` sau khi DB cập nhật thành công.

---

## 3. Docker Volume Bền Vững (`compose.local.yaml`)

- Volume `avatar-data` được mount cố định tại `/app/storage/avatars` với quyền user `node:node` trong `services/identity-service/Dockerfile`.
- Khi cần triển khai nhiều instance trên Cloud (Production), hãy cấu hình 3 biến Cloudinary để toàn bộ replica dùng chung object storage:
  ```env
  AVATAR_STORAGE_DRIVER=cloudinary
  CLOUDINARY_CLOUD_NAME=...
  CLOUDINARY_API_KEY=...
  CLOUDINARY_API_SECRET=...
  ```
