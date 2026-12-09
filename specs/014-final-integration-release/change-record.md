# Clarification và quyết định

| ID | Phương án | Phạm vi |
| --- | --- | --- |
| INT-D01 | Tách checkpoint bàn giao và candidate Platform/Operations | INTERNAL_DEVELOPMENT_DECISION |
| INT-D02 | Booking 001–014 giữ nguyên, Operations SQL chuẩn bị ở số tạm nếu dùng lab | MIGRATION_COORDINATION_REQUIRED cho shared |
| INT-D03 | Giữ duy nhất `/api/v1/reports/revenue`, `reports.read` | Cập nhật docs là đề xuất nhóm |
| INT-D04 | Billing giữ read-only, checkout/payment dịch vụ chờ contract của Nam + Hiền | PROPOSED |
| INT-D05 | MANAGER/RECEPTIONIST provision trong lab với Identity admin, quyền chung do Khánh quản lý | INTERNAL_DEVELOPMENT_DECISION cho lab |
| INT-D06 | JWT ký đúng nhưng role không hợp lệ ngoài GUEST trả 401 INVALID_TOKEN trên candidate theo Platform. Quyền tài khoản hợp lệ và yêu cầu từ chối truy cập giữ nguyên. Standalone 013 giữ contract cũ; fixture GUEST vẫn bị từ chối 403. | Candidate 014; cập nhật contract nhóm còn PROPOSED. |
| INT-D07 | Booking server kiểm Identity status và session version trước handler; dùng lại profile trong Booking create và Membership tự phục vụ. Giữ số permission hiện tại và policy riêng của mỗi handler. | Candidate 014; review Platform trước release. |

Test Revenue của candidate ghi `UNKNOWN` là JWT role không hợp lệ; 107 ca runtime giữ tiêu chí cũ. Không mở alias /api/v1/manager/revenue.
