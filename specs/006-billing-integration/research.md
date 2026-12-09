# Clarify · 006

| ID | Quyết định nội bộ | Cơ sở và phối hợp |
| --- | --- | --- |
| BI-D01 | Tiền phòng giữ snapshot Booking. Chỉ payment H02 SUCCEEDED và cùng amount hợp lệ được tính là đã trả. | H02 hiện là full room payment và một attempt thành công tối đa. Không có contract partial room hoặc service settlement. |
| BI-D02 | Chỉ COMPLETED tính phí dịch vụ, dịch vụ giá 0 vẫn hiển thị, giá/tên từ snapshot. Phí dịch vụ mang nghĩa vụ riêng. | Lifecycle 004 và snapshot 003/005 đủ để tính. Cách thu khoản này và điểm nối checkout giữ PROPOSED cho trao đổi với Nam. |
| BI-D03 | Tái sử dụng dữ liệu và một câu SQL với snapshot MVCC. Không có migration, bảng, ledger hoặc công việc ghi mới. | Tính tổng nguyên và kiểm miền trước response. Read-only nên không có duplicate settlement trong 006. |
| BI-D04 | Endpoint Commerce staff phản chiếu `payments.read` giao `bookings.read`, phục vụ phát triển nội bộ. | Platform role provisioning và phân quyền tích hợp chung còn PROPOSED. |
| BI-D05 | Booking hủy không phát sinh phí phòng. Nghĩa vụ từ dịch vụ đã hoàn thành xuất hiện riêng. | 005 cho hủy booking chưa trả phòng và giữ lifecycle đơn. Cần xác nhận chính sách hủy của nhóm trước tích hợp chung. |

Quyết định trên là giả định triển khai nội bộ theo yêu cầu 006, không đại diện phê duyệt nhóm.
