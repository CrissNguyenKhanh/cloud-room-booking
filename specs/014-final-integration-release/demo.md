# Kịch bản demo trên lab cô lập

Dùng account synthetic của lab hoặc staff tạo qua POST /api/v1/admin/staff. Chọn phòng test có lịch trống. Chuẩn bị campaign và voucher còn hiệu lực bằng màn hình staff. Đăng nhập theo vai trò thực, dùng production bundle ở real mode. Dùng hai booking khác nhau cho phí dịch vụ và hoàn tiền.

## Customer

1. Đăng nhập, tự đăng ký Membership, ghi nhận số điểm trước giao dịch.
2. Chọn phòng test A và áp voucher. Ghi giá gốc, tiền giảm và giá đã chốt. Xác nhận có thể thử lại an toàn khi lỗi.
3. Payment MOCK. Vào My Bookings, Billing, Loyalty và xem điểm/hạng theo policy. Kiểm giá sau ưu đãi trùng payment.
4. Đặt dịch vụ trên A và xem theo dõi. Sau khi lễ tân đánh dấu COMPLETED, xem phí này trong Billing dưới khoản chưa thu. Mở invoice A và chọn chế độ in.
5. Booking test B đã thanh toán và đủ điều kiện refund, không có stay hoặc dịch vụ chặn. Sau staff refund, kiểm Refund history và invoice adjustment.

## Staff

1. RECEPTIONIST vào quản lý đơn dịch vụ A, xác nhận rồi chuyển trạng thái theo luồng. Cổng Operations có overview/rooms/calendar; write check-in/check-out chờ contract.
2. MANAGER quản lý danh mục, xem hồ sơ thành viên, kiểm voucher/promotion, phát hành invoice. Giữ invoice của A là chứng từ thu tiền phòng MOCK.
3. Hoàn tiền B. Kiểm cancel, một refund, loyalty reversal nếu có EARN, invoice adjustment và thông báo.
4. Mở Revenue, chọn kỳ chứa các sự kiện. Đối chiếu gross, refund, net, phí dịch vụ chưa thu và xuất CSV. Số demo lấy từ runtime fixture. Ảnh concept 013 chỉ minh họa bố cục, không dùng số minh họa thay số thật.
