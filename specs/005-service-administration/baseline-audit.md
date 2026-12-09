# Targeted baseline audit · 005

Baseline GitHub đã xác minh: BE `f54a227e610acb9c0eb0af836b8340fd1c1abd23`, FE `07cff98a5db91f25b9c5c4dd70eeb32ff0ffc827`. Phase 004 có 147 BE PASS, 186 FE PASS, build và smoke. H02/H12/003/004 runtime backlog 40 case.

- **IMPLEMENTED_LOCAL** H12 GET public và Booking catalog 006. Cột tên/mô tả có trim/length, price int32 VND, AVAILABLE/UNAVAILABLE, URL nullable. BE và FE dùng host allowlist HTTPS.
- **IMPLEMENTED_LOCAL** 003 khóa booking → catalog FOR SHARE rồi chốt giá/tên/quantity. 004 khóa booking → order, cập nhật lifecycle và audit. Giá đơn đã lưu độc lập cột catalog.
- **PARTIAL** Platform `ad547e6` cấp `services.manage` cho RECEPTIONIST, MANAGER, ADMIN. Handoff cho lễ tân nói riêng desk service orders/payments; chưa cấp sửa giá. FE có MainLayout, ProtectedRoute, table, state, dialog và badge.
- **MISSING** Staff catalog list/summary, create/edit/state, revision và last editor.
- **UNVERIFIED** PostgreSQL/real E2E. 36 refs hiện có chứa migration đến 008, không có 009. Giữ 006–009 tạm khi phối hợp.

Nguồn: constitution của repo, roadmap, HIEN-COMMERCE-HANDOFF, MODULE-BOUNDARIES, ROLE-PERMISSION-MATRIX, AUTH-CONTRACT và API-CONVENTIONS trong snapshot Platform. [004 review](../004-service-order-management/final-review.md).
