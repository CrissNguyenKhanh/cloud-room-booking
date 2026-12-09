# Change record · 012

- Legacy booking shape và hash giữ nguyên khi không gửi các field pricing. Snapshot chỉ xuất hiện với ưu đãi. Booking Billing giữ booked_amount là total_price cuối.
- Runtime 011/TC-06 tiếp tục chạy upgrade 012→013 bằng production runner giới hạn đúng prefix. 012/TC-06 nối tiếp 013→014, giữ các row lịch sử; cột mới null.
- Tier benefits 009 giữ phân loại catalog; Membership ACTIVE có lối vào ưu đãi phòng. Chương trình thực tế, hạng và thời gian vẫn quyết định tại Booking Service.
