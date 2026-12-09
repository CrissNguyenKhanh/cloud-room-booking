# Feature Specification · Vouchers & Promotions 012

Owner Hiền. Policy nội bộ. Quyết định tích hợp giữ PROPOSED.

## User stories

- Khách xem ưu đãi công khai, dùng hoặc bỏ mã, xem giá trước/sau và xác nhận mức giá do server báo.
- Staff quản lý chương trình/mã, thời gian, quota và điều kiện hạng, tra usage đã ghi.
- Nhóm đối chiếu original/discount/final, thu/hoàn/thực thu qua payment, ledger và chứng từ.

| FR | Yêu cầu |
| --- | --- |
| FR-01 | Promotion công khai/riêng, voucher normalized, một lựa chọn mỗi booking. |
| FR-02 | Tính BigInt: PERCENT_BPS làm tròn xuống hoặc FIXED_VND, cap/min, starts inclusive và ends exclusive, giá sau giảm dương. |
| FR-03 | Quote chỉ đọc. Booking xác nhận opaque token và tính lại. Thay đổi phải xác nhận lại. |
| FR-04 | Hash legacy giữ nguyên. Hash mới chứa lựa chọn chuẩn hóa và token, replay trước kiểm eligibility/quota. |
| FR-05 | Serialize quota chương trình/per-user và commit booking+snapshot nguyên tử. Lượt đã dùng giữ qua cancel/refund. |
| FR-06 | Dùng Membership ACTIVE và policy 009, tính tier từ authoritative ledger, giữ snapshot. |
| FR-07 | Payment/Billing/Loyalty/Refunds/Invoices dùng final amount, giữ nguồn số liệu original/discount/collection cho Revenue. |
| FR-08 | API strict/no-store theo quyền. Guest chỉ xem public. MANAGER/ADMIN quản lý, optimistic version, search/filter/page/usage. |
| FR-09 | Checkout có apply/remove, public offers, error/retry, giá mới và forecast, UI staff sửa/tạo/vô hiệu hóa, responsive. |
| FR-10 | Migration clean, 013 upgrade/rerun và hồi quy 92 ca trước. |

| AC | Điều kiện |
| --- | --- |
| AC-01 | Tỷ lệ basis points/cố định, floor, cap, min, thời gian, overflow, zero. |
| AC-02 | Mã sai/hết hạn/disabled và promotion riêng tư bị chặn. Public không lộ mã. |
| AC-03 | Quote không consume. Thay đổi giá/policy/eligibility/voucher sau quote trả conflict. |
| AC-04 | Replay hash legacy và cùng key thắng khi đã hết quota. Khác lựa chọn/token bị từ chối. |
| AC-05 | Race lượt cuối, per-user, cùng key, mutation staff, overlap và rollback bảo toàn quota. |
| AC-06 | ACTIVE tier đủ điều kiện, INACTIVE/thiếu hạng bị chặn, snapshot không đổi. |
| AC-07 | Payment, EARN, refund, reversal, invoice và adjustment khớp final. Billing tách original/discount/final. |
| AC-08 | Staff quản lý và lọc, Customer/Guest scope đúng, giá client bị từ chối. |
| AC-09 | Chromium khách và Admin kiểm tạo/áp mã, lỗi, quản lý, usage và disable, 360/1280. |
| AC-10 | Migration không backfill, giữ hash và financial snapshots cũ. |
| AC-11 | Full suites, syntax, build và 92 ca hồi quy. |

Ngoài phạm vi gồm stacking, tier redemption, phí dịch vụ, gateway thật, scheduler, final settlement và Revenue Dashboard.
