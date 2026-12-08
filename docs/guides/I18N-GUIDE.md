# Hướng Dẫn Đa Ngôn Ngữ VI / EN (K19 — i18n Guide)

## 1. Cấu Trúc Hệ Thống Đa Ngôn Ngữ (`MiroCloudFE`)

- Thư viện: `i18next` + `react-i18next` (tài nguyên JSON đóng gói tĩnh, không nhấp nháy chữ gốc khi chuyển trang).
- Entrypoint: `src/i18n/index.js` được khởi tạo trong `src/main.jsx` qua `<I18nextProvider i18n={i18n}>`.
- Dictionaries tại `src/i18n/locales/{vi,en}/`:
  - `common.json`: header, footer, navigation portals/routes, language switcher, notifications, roles, pagination, network/HTTP error fallback.
  - `auth.json`: `/login`, `/register`, Google OAuth UI & callback, `/forgot-password`, `/reset-password`, `403`, `404`, thông báo thu hồi phiên.
  - `account.json`: `/account`, Upload/Xóa avatar, `/account/security`.
  - `support.json`: `/help` (Help Center/FAQ), `/account/support`, `/support` / `/admin/support`, Live Chat Widget & Drawer.
  - `admin.json`: Admin Dashboard, Users, Staff, Audit Logs, System Settings, FAQ CMS.
- Formatter theo locale: `src/i18n/format.js` (`formatDateTime`, `formatDateOnly`, `formatTimeOnly`, `formatCurrency`, `formatNumber`) tự định dạng `vi-VN` / `en-US` theo múi giờ `Asia/Ho_Chi_Minh`.

---

## 2. Cách Hoạt Động Của Language Switcher & Lưu Trữ

- Component `src/components/common/LanguageSwitcher.jsx` xuất hiện trên thanh điều hướng công khai (`Header.jsx`) và thanh topbar cổng quản trị/nhân viên (`DashboardLayout.jsx`).
- Khi người dùng bấm **VI** hoặc **EN**:
  1. Cập nhật `i18n.changeLanguage(next)` và `<html lang="vi|en">`.
  2. Lưu khóa `cloudstay.language.v1` vào `localStorage` để giữ ngôn ngữ sau reload/đăng xuất.
  3. Nếu đang đăng nhập, tự đồng bộ trường `preferredLanguage` lên server (`PATCH /api/v1/users/me`), để trình duyệt mới khi đăng nhập lại vẫn tải đúng ngôn ngữ hồ sơ người dùng.

---

## 3. Quy Ước Cho Thành Viên Nhóm (Thạch / Hiền / Nam)

Khi bổ sung màn hình mới vào `MiroCloudFE`:
1. Tạo thêm namespace riêng (ví dụ `booking.json`, `operations.json`) trong cả `src/i18n/locales/vi/` và `src/i18n/locales/en/`, sau đó import vào `src/i18n/index.js`.
2. Giữ 100% khóa đối xứng giữa `vi` và `en` — bộ test `src/features/platform/Phase5Features.test.jsx` kiểm tra tự động parity tất cả khóa dịch để phát hiện thiếu key ngay trong CI/Vitest.
3. Sử dụng `useTranslation('namespace')` cho text và `src/i18n/format.js` khi render ngày giờ hoặc tiền tệ VND.
