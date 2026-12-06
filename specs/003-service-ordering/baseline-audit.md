# Targeted Baseline Audit · 003 Service Ordering

**Nguồn** BE Phase 1 `278e667`, FE `89e4410`, Platform/RBAC `ad547e6`. Checkpoint Phase 1 đã push. PostgreSQL và browser real mode Phase 1 vẫn `BLOCKED_ENVIRONMENT`.

| Hiện trạng | Phân loại | Bằng chứng và hướng tái sử dụng |
| --- | --- | --- |
| H12 danh mục và bảng dịch vụ | IMPLEMENTED_LOCAL | `services/booking-service/db/migrations/006_hotel_services.sql`, `src/modules/commerce/service-catalog-*.js`: giá VND int32, hai trạng thái, GET public. |
| Booking và hủy | IMPLEMENTED_LOCAL | `src/repositories/booking-repository.js`: `findBooking` khóa hàng; `src/services/booking-service.js` hủy trong transaction. `GET /api/v1/bookings/me` có status và phân trang. |
| Auth và quyền | PARTIAL | Auth c2/Phase 1 xác minh JWT. Platform `ad547e6` có `services.order_own` cho CUSTOMER/ADMIN và normalize USER. Handoff, MODULE-BOUNDARIES, ROLE-PERMISSION-MATRIX và AUTH-CONTRACT xác nhận ownership Booking và quyền stateless. |
| Luồng FE | PARTIAL | `ServiceCatalogPage`, `ServiceCatalogCard`, `ProtectedRoute`, `api.bookings.mine`, client giữ phiên, trạng thái và formatter VND dùng lại được. Catalog Phase 1 chỉ đọc. |
| Service order | MISSING | Tìm mã, migrations, route, test và hồ sơ Phase 1. Chưa có bảng/POST/đọc own, luồng FE hoặc mặc định đặt/giới hạn được phê duyệt. |
| Kiểm thật | UNVERIFIED | Không có đích PostgreSQL riêng được cấp quyền. Không kết nối hay dùng cấu hình chung. |

Kiểm 29 Git refs đã có trước khi tạo worktree 003. Booking có version đã đặt tên tới 006. Dùng 007 trên nhánh riêng, giữ cả 006 và 007 ở trạng thái tạm để nhóm phối hợp lại. Không cập nhật migration lịch sử. Handoff có đề cập event tương lai nhưng cần phối hợp constraint và Notification, nằm ngoài 003.
