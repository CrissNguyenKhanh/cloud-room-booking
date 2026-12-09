# Feature Specification: 005 Service Administration

**Branch** `codex/005-service-administration` · **Owner** Hiền.

## User Scenarios & Testing

### User Story 1 · Manager xem danh mục (P1)
- **AC-01** MANAGER/ADMIN truy cập list. RECEPTIONIST, CUSTOMER/USER, HOUSEKEEPING, SUPPORT bị 403; guest 401. Lễ tân vẫn dùng được quản lý đơn 004.
- **AC-02** Hiển thị total/available/unavailable toàn danh mục, search theo tên và lọc trạng thái, phân trang ổn định. Dịch vụ có ảnh hợp lệ được xem trước; thiếu/ảnh lỗi có fallback.

### User Story 2 · Manager thêm và chỉnh dịch vụ (P1)
- **AC-03** Tạo mới với tên/mô tả hợp lệ, giá nguyên 0 đến 2.147.483.647, VND, ảnh nullable và status enum. Nếu thiếu status dùng UNAVAILABLE. HTTP 201 và public GET phản ánh dữ liệu.
- **AC-04** Chỉnh các trường được phép, giữ UUID và ghi version, thời gian, UUID actor. Không cho mass assignment, currency ngoài VND hoặc hard delete.
- **AC-05** URL chỉ HTTPS thuộc host đã duyệt, không userinfo, port tùy chỉnh, query/fragment hay token. URL không đạt nhận 400; public DTO không lộ URL legacy ngoài policy.
- **AC-06** Hai update cùng version chỉ một thành công. Stale nhận 409, ID thiếu nhận 404. Dialog có confirm availability, loading, lỗi và retry đọc. Gửi lỗi mơ hồ yêu cầu tải lại để kiểm kết quả trước khi thao tác tiếp.

### User Story 3 · Giữ lịch sử đặt (P1)
- **AC-07** Giá/tên đã snapshot của đơn cũ, quantity/tổng, history, payment và booking không đổi. Đơn mới nhận giá mới; UNAVAILABLE chặn đơn mới, đơn cũ còn nguyên.
- **AC-08** Update catalog và create order đồng thời được phân định theo cùng row lock, không có snapshot nửa cũ/nửa mới. H02/H12/003/004 còn tương thích.
- **AC-09** Dùng được desktop/mobile, xác thực thật và đọc server response, có empty/load/error/retry.

### Edge Cases
Dịch vụ 006–008 cũ có version 0, last editor/time null. Update chỉ khóa một hàng catalog; không lấy lock booking sau lock đó. Giá 0 hợp lệ. Tạo gặp lỗi mạng không tự gửi lại. Summary không phụ thuộc filter.

## Requirements

### Functional Requirements

| ID | Yêu cầu |
| --- | --- |
| FR-001 | Tách quyền quản trị catalog MANAGER/ADMIN khỏi quyền xử lý đơn. |
| FR-002 | List gồm summary, tìm kiếm tên, lọc, phân trang và metadata cập nhật. |
| FR-003 | Tạo và PATCH qua allowlist, validation đúng constraint, currency VND. |
| FR-004 | Áp policy ảnh H12 ở write/read/preview; không kích hoạt upload. |
| FR-005 | Update có version, actor và thời gian; trạng thái đổi qua xác nhận UI. |
| FR-006 | Giữ nguyên dữ liệu đã snapshot và dùng khóa catalog cho thứ tự update/order. |
| FR-007 | UI CloudStay responsive có form, preview và valid/loading/empty/error/retry. |
| FR-008 | Giữ public GET H12, own/management routes, Booking và Payment. |

### Key Entities
HotelService, CatalogRevision (version, last editor UUID và timestamp trên chính hàng catalog), ServiceOrder snapshot.

## Success Criteria
1. Manager tạo, chỉnh giá và ngừng cung cấp một dịch vụ. Public đọc đúng trạng thái và đơn mới dùng giá hiện hành.
2. Hai chỉnh sửa cùng version tạo một kết quả và một conflict; chỉ đúng actor có quyền.
3. Order/booking/payment cũ giữ nguyên. UI dùng được ở 360/1280 px.

## Assumptions
Mặc định mới UNAVAILABLE, latest editor metadata là đủ, không tạo audit event mới. Giữ quyết định tại PROPOSED cho tích hợp nhóm. Phát triển nội bộ theo ủy quyền Hiền. Ngoài scope hard delete, billing/refunds/invoices/vouchers/promotions/membership/loyalty/revenue, upload và service mới.

## Clarifications

- Summary toàn danh mục, search theo tên không phân biệt hoa/thường; status filter ảnh hưởng list.
- Form xác nhận khi tạo AVAILABLE hoặc chuyển trạng thái. Frontend preview chỉ hiển thị host được duyệt.
- Version mới tăng sau mỗi PATCH được chấp nhận. Đơn đã đặt giữ snapshot dù dịch vụ đổi tên, giá và trạng thái.
