# Contract — Revenue HTTP

`GET /api/v1/reports/revenue?from=2042-01-01&to=2042-02-01&timezone=Asia%2FHo_Chi_Minh&granularity=day`.

Tất cả query params bắt buộc, mỗi param nhận đúng một string. `from` và `to` ngày lịch ISO từ 1900 đến 9998, nửa mở, tối đa 366 ngày. Chỉ timezone Asia/Ho_Chi_Minh và group day/month. Kỳ trước liền kề, cùng số ngày lịch.

200 `{data:{currency, timezone, granularity, range:{from,to}, summary, previous:{range,summary}, comparison:{net_change_amount,net_change_percent}, series:[]}}`. `currency` = VND. series có `from,to` được cắt theo range, theo ngày/tháng, có hàng 0 và tăng dần. Summary/series có `cash:{gross_amount,refunded_amount,net_amount,payment_count,refund_count,average_payment_amount}`, `bookings:{booking_count,original_amount,discount_amount,final_amount}`, `services:{completed_count,uncollected_amount}`. previous.summary chỉ có đối tượng cash. Amounts/counts là chuỗi số nguyên (net và net change có thể âm). Average là VND làm tròn nửa lên, 0 khi không thu thành công. `net_change_percent` là chuỗi hai chữ số thập phân, null nếu net trước bằng 0. Phí dịch vụ không vào cash. Không xuất mã định danh khách hay giao dịch.

JWT ACTIVE và reports.read (MANAGER/ADMIN) bắt buộc, anonymous 401, vai trò khác 403. Validation 400, lỗi nội bộ 500, envelope hiện hành và X-Request-Id. Cache-Control no-store. Endpoint chỉ đọc. CSV tạo trong browser từ series trong payload đã xác nhận.
