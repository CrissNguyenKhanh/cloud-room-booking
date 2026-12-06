# Targeted audit · Billing Integration

**Ngày** 06/12/2026 · **Owner** Hiền · **Baseline** BE `0d1373e69616e0a35eee5c8f85715b342508d757`, FE `af5e9289a0b480a57b647d3394e7cdc7028c7ec2`. Gồm checkpoint 005 và bằng chứng [runtime 44/44](../005-service-administration/runtime-acceptance.md).

| Thành phần | Quan sát | Hệ quả |
| --- | --- | --- |
| `booking.bookings` | Migration 002 giữ `total_price bigint` của phòng, và `booking-service.js` tính từ giá/đêm × số đêm. | Tiếp tục dùng snapshot tiền phòng. |
| `booking.payments` | Migration 003 chỉ cho MOCK/VND. Partial unique index cho tối đa một attempt PENDING hoặc SUCCEEDED mỗi booking. `payment-service.js` chuẩn bị amount từ `booking.total_price`. | Payment H02 thanh toán tiền phòng. Booking đã paid vẫn có thể phát sinh phí dịch vụ. Không quyết toán chung bằng payment H02. |
| `booking.service_orders` | Migration 007 lưu snapshot tên, số lượng, đơn giá, VND. `total_amount` do PostgreSQL sinh. Migration 008 thêm lifecycle, audit và version. | Dùng đơn COMPLETED để tính phí dịch vụ. Catalog hiện hành không tham gia tính tổng. |
| Hotel Operations | Handoff giao check-in/check-out/stay cho Nam. Nhánh BE 005, `origin/main` và Platform handoff chưa cung cấp contract chốt khoản phụ phí hoặc receipt checkout có thể tích hợp. | 006 cung cấp tổng kết read-only và nghĩa vụ chưa thu. Điểm bàn giao cho checkout cần phối hợp. |
| RBAC | BE 005 xác thực JWT và fallback theo role dùng trong Commerce. Platform định nghĩa `bookings.read_own`, `payments.read`, `bookings.read`. Identity 005 chỉ cấp USER/ADMIN. | Owner đọc theo UUID và ownership. Staff đọc theo giao của quyền payments.read/bookings.read. Không mở quyền thao tác hay sửa middleware dùng chung. |
| Khoảng trống | Hai repo chưa có endpoint/view tổng hợp phòng và phí dịch vụ theo booking. | Mở rộng Booking Service Commerce và dùng các điểm vào UI hiện có. |

[Commerce handoff](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/team/HIEN-COMMERCE-HANDOFF.md) · [Nam Operations handoff](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/team/NAM-OPERATIONS-HANDOFF.md) · [Module boundaries](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/MODULE-BOUNDARIES.md) · [Permission matrix](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/ROLE-PERMISSION-MATRIX.md)
