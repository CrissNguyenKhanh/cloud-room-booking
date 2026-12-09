# Feature Specification · Refunds 010

**Owner** Hiền. **Phạm vi** phát triển nội bộ theo yêu cầu 010. Các quy tắc cần nhóm duyệt để tích hợp giữ PROPOSED.

## User stories

- US1 · Staff xem lịch sử payment, điều kiện và số tiền hoàn. Staff xác nhận một lần với lý do, rồi đối chiếu hoặc gửi lại cùng intent nếu mất phản hồi.
- US2 · Khách đọc khoản hoàn của chính mình và phân biệt payment lịch sử với booking đã hủy, số đã thu/đã hoàn/thực thu và số điểm bị thu hồi.
- US3 · Nhóm kiểm toán nối được payment, actor, reason, refund, cancellation và reversal qua dữ liệu lịch sử.

## Requirements

| FR | Yêu cầu |
| --- | --- |
| FR-01 | Full MOCK VND theo số tiền SUCCEEDED gốc, một lần mỗi payment và có actor/lý do. |
| FR-02 | Refund kèm hủy booking CONFIRMED trước 14:00 ICT tối thiểu 24 giờ, đủ điều kiện Operations và không có đơn dịch vụ khác CANCELLED. |
| FR-03 | Refund, cancel, outbox và reversal cùng giao dịch. Replay cùng actor/key/payment/reason trả kết quả cũ, key khác không hoàn trùng. |
| FR-04 | REVERSAL append-only, khớp EARN và snapshot của payment. Bỏ qua khi payment không có EARN. |
| FR-05 | Balance là tổng signed, lifetime là tổng EARN, qualifying là tổng EARN và REVERSAL. Tier tự xuống hạng theo 009. |
| FR-06 | Billing đọc gross, refund và net cùng snapshot. paid_amount là net. Booked amount và payment gốc vẫn giữ lịch sử. |
| FR-07 | API phân quyền own/staff và xác thực JWT tại backend. Read-only cho khách, staff có payments.manage mới thực thi. |
| FR-08 | Giao diện staff có lọc payment, xác nhận, history, lưu intent khi mất phản hồi. Khách thấy kết quả refund và lịch sử điểm, responsive 360/1280. |
| FR-09 | Giữ bộ hồi quy 001–009 và kiểm database clean/upgrade/rerun trong lab cô lập. |

## Acceptance criteria

| AC | Điều kiện |
| --- | --- |
| AC-01 | Staff hợp lệ hoàn chính xác số tiền payment SUCCEEDED của booking hợp lệ. Payment giữ SUCCEEDED. |
| AC-02 | PENDING, FAILED, sát ngày, có stay hoặc đơn khác CANCELLED bị chặn. Route hủy cũ giữ guard. |
| AC-03 | Cùng key/payload 201 rồi 200 replay, khác payload bị chặn. Cạnh tranh khác key chỉ một refund/cancel/outbox. |
| AC-04 | Ledger lỗi rollback toàn bộ. Giữ thứ tự khóa tương thích payment, service orders và cancellation. |
| AC-05 | Có EARN thì đúng một negative REVERSAL dù Membership INACTIVE. Không có EARN thì chỉ refund. |
| AC-06 | Lifetime giữ nguyên, số dư và qualifying giảm chính xác, tier giảm qua ngưỡng. |
| AC-07 | Billing giữ giá phòng gốc và lịch sử SUCCEEDED, gross = refunded + net. Booking hủy đầy đủ có charge/net/due bằng 0. |
| AC-08 | Customer legacy USER chỉ xem giao dịch của mình. RECEPTIONIST/HOUSEKEEPING/SUPPORT bị chặn mutation. |
| AC-09 | DTO/history phân trang thứ tự ổn định; no-store, request ID và error envelope; giấu key. |
| AC-10 | Chromium kiểm Admin refund và phục hồi kết quả timeout, khách reload xem booking/billing/loyalty; 360/1280. |
| AC-11 | Clean, 011 upgrade, rerun bảo toàn dữ liệu; 78 case cũ, unit suites, syntax và build có bằng chứng. |

Ngoài phạm vi gồm partial refund, tiền thật, chargeback, invoice, voucher, promotions, redemption, revenue, settlement dịch vụ, checkout và sự kiện notification mới.
