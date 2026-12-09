# Versioned change record · 010

- Loyalty API mở rộng transaction_type từ EARN sang EARN/REVERSAL và points_delta thành chuỗi số nguyên có dấu. Balance và qualifying giảm theo reversal, lifetime giữ tổng EARN. Tất cả response của thành viên chưa hoàn tiền tương thích 008/009.
- Billing 006 có thêm breakdown sau khi refund. paid_amount là thực thu. Cây fixture và giá lịch sử không đổi.
- Harness 008/TC-08 vẫn chạy đúng đoạn nâng cấp 010→011 bằng production runner giới hạn prefix. Case mới 010/TC-06 chạy tiếp 011→012 để bảo toàn cùng dữ liệu lịch sử và một EARN thật.
- Luồng hủy thông thường và tiêu chí runtime của 001–009 giữ nguyên. Thông báo hủy dùng lý do công khai cố định; lý do staff xuất hiện trong audit refund theo quyền.
