# Targeted Baseline Audit · 004

Baseline đã push và fetch lại: BE `9a2764d0b3792516c136df0f96da92718954ab97`, FE `ed869f378ea5b781e4850e91634b3b2b1efdf05d`. Branch `codex/004-service-order-management`. Checkpoint 003 giữ 140 BE PASS, 3 PG skip, 179/179 FE và build PASS.

- **IMPLEMENTED_LOCAL** 003 migration 007, create/own receipt, idempotency lock, H12 và Payment MOCK. 003 chỉ có PLACED. Booking đã có code, owner UUID, ngày và trạng thái. Không có tên/email khách trong Booking.
- **PARTIAL** Auth JWT Phase 1; Platform `ad547e6` từ remote-tracking ref định nghĩa `services.order_own` cho CUSTOMER/USER/ADMIN và `services.manage` cho RECEPTIONIST, MANAGER, ADMIN. FE có ProtectedRoute, AdminRoute chỉ cho ADMIN, table/badge và dialog dùng được.
- **MISSING** Quản lý lifecycle, own-list, staff list/detail, audit trạng thái. `SERVICE_ORDER_UPDATED` hiện chỉ có tài liệu contract dự kiến, chưa có Booking CHECK hay Notification validator.
- **UNVERIFIED** 006/007 tạm, không có 008 trong refs hiện có. PostgreSQL và E2E real mode chưa có lab riêng.

Đối chiếu constitution, HIEN-COMMERCE-HANDOFF, MODULE-BOUNDARIES, ROLE-PERMISSION-MATRIX, AUTH-CONTRACT, API-CONVENTIONS trên Platform, cùng [spec 003](../003-service-ordering/spec.md) và [contract 003](../003-service-ordering/contracts/service-order-http.md).
