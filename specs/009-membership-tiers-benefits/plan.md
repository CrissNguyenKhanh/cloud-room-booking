# Technical plan · 009

## Constitution check

I–X áp dụng cho nhánh phát triển nội bộ. Booking tiếp tục sở hữu data; không schema change, cross-service SQL/import hoặc mở rộng RBAC. Endpoint cư xử như 008 khi không opt-in. Shared integration cần duyệt policy và các dependency còn mở.

## Design

- Reuse một statement Loyalty: tổng balance, lifetime, qualifying EARN, Membership status và history. Cast SUM numeric sang text. Node BigInt so sánh tier và tính progress trong khoảng hạng; chỉ đổi bounded basis points sang Number sau phép tính.
- Policy static versioned trong một module Booking. Query opt-in strict, response thêm tier chỉ khi được yêu cầu, dữ liệu policy catalog cùng response. UI hiển thị DTO có validation; không có bảng threshold riêng.
- FE LoyaltyPanel dùng cùng request để render tier và history. Membership card có màu/icon từ hạng đã trả. Reload hoặc nút cập nhật lấy dữ liệu mới, status change từ 007 trigger đọc lại. Staff dùng cùng UI, không có thao tác ghi thêm.
- PostgreSQL lab tạo điểm qua payment đủ điều kiện, không update ledger. Kiểm 72 case cũ, ngưỡng/cạnh tranh snapshot, RBAC, browser 360/1280 và quyền lợi không đổi giá. [Contract](contracts/tiers-http.md) · [Data model](data-model.md) · [Quickstart](quickstart.md)
