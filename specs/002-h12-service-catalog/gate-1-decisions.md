# Gate 1 decision register — H12 Service Catalog

**Trạng thái hiệu lực** `APPROVED_BY_HIEN` cho triển khai độc lập · **Nghiệm thu runtime** `PENDING`

Hiền phê duyệt trực tiếp H12-D01–D03 theo chỉ thị DEVELOPMENT AUTHORIZATION trong chat ngày 06/12/2026, với BE `c2a1e93` và FE `e2bcef0`. Phạm vi là nhánh phát triển độc lập, unit/HTTP tests và build. Quyết định này không đại diện cho Khánh hoặc owner khác. Tài nguyên chung, số migration chính thức, PostgreSQL/E2E và tích hợp phát hành vẫn cần xác nhận tương ứng. Các ghi nhận review cũ bên dưới là lịch sử.

| ID | Vấn đề cần nhóm chốt | Đề xuất và lý do | Phương án thay thế | Người xác nhận | Trạng thái | Ảnh hưởng |
| --- | --- | --- | --- | --- | --- | --- |
| H12-D01 | Service sở hữu, baseline code và phối hợp migration | Booking Service, schema `booking`, module Commerce do Hiền phụ trách. Chọn BE `c2a1e93` + FE `e2bcef0` làm pair đối chiếu ban đầu. Chốt SHA triển khai riêng H12 và số migration với các owner Booking. Handoff `ad547e6` đã dành `/api/v1/services*`. | Nếu nhóm chọn foundation `ad547e6`, xác nhận baseline FE tương ứng và rà hợp đồng RBAC/app riêng. Identity/Notification khác trách nhiệm, tách microservice mới làm tăng phạm vi vận hành. | Khánh, Hiền và các owner Booking/FE | `APPROVED_BY_HIEN` | FR-001, FR-002, FR-007, FR-008 · AC-01, AC-02, AC-10, AC-12 |
| H12-D02 | Ai được xem, semantics khả dụng và giá | Public, một list endpoint và mục **Dịch vụ** ở `/services`. Hiện cả `AVAILABLE` và `UNAVAILABLE` để khách biết dịch vụ nào tạm ngưng. VND nguyên, giá 0 hợp lệ. | View sau login hoặc ẩn mục `UNAVAILABLE` nếu chính sách công bố yêu cầu. Các lựa chọn đó làm thay đổi contract và acceptance cases. | Khánh, Hiền, owner FE/sản phẩm | `APPROVED_BY_HIEN` | FR-001, FR-003, FR-004, FR-006, FR-007 · AC-01, AC-03, AC-04, AC-06, AC-09, AC-10, AC-13 |
| H12-D03 | Bộ dữ liệu công bố tối thiểu, nguồn ảnh và quyền fixture | Owner nội dung cung cấp tên, mô tả, giá, trạng thái và ảnh HTTPS công khai đã duyệt. Cho phép `image_url: null` và fallback. Dùng fixture tổng hợp riêng trên PostgreSQL test đã cấp, cung cấp dữ liệu qua BE. Xác định người được nạp fixture ngoài API H12. | Dùng host ảnh khác đã được duyệt hoặc để placeholder tạm thời cho mục thiếu ảnh. Có fixture với ảnh hợp lệ để kiểm happy path. Nguồn ảnh từ room hoặc hardcode danh mục FE không đáp ứng dữ liệu độc lập. | Hiền, owner nội dung, Khánh, owner DB test và owner FE | `APPROVED_BY_HIEN` | FR-002, FR-004, FR-005, FR-007, FR-008 · AC-02, AC-06–AC-08, AC-11–AC-13 |

## Clarify và điều kiện đóng Gate

- Quyết định đã có từ yêu cầu là Phase 1 read-only, giữ design system, không mở đặt dịch vụ, đơn, thanh toán, phụ phí, quản trị hoặc membership. Dữ liệu đến từ backend, xét environment Windows/Node và phân công Thạch như yêu cầu. Các chi tiết ở ba mục trên vẫn là đề xuất.
- Căn cứ duyệt lưu theo người duyệt, ngày, SHA và tham chiếu biên bản/PR. Cần chốt owner/baseline, quyền xem và chính sách dữ liệu trước khi lập plan. Cấp quyền thực thi trên DB test trước khi chạy migration hoặc fixture. H12 không cần chờ phê duyệt các quyết định H02 để tiếp tục review đặc tả.
