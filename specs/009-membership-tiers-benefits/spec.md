# Đặc tả 009 · Membership Tiers & Benefits

Owner Hiền. Phạm vi phát triển nội bộ, policy chính thức còn PROPOSED.

## User scenarios

- **US1, P1** Thành viên xem hạng hiện tại, điểm xét hạng, tiến độ, hạng tiếp theo và quyền lợi. Thanh toán đủ điều kiện phản ánh hạng mới ở lần đọc tiếp theo hoặc khi bấm cập nhật.
- **US2, P1** Thành viên tạm dừng vẫn xem hạng và lịch sử. Nhãn quyền lợi tạm ngưng thay đổi theo Membership. Kích hoạt lại sử dụng cùng hồ sơ và số điểm.
- **US3, P2** Manager/Admin xem hạng và quyền lợi tại chi tiết Membership, cùng quy tắc như khách. Staff ngoài quyền bị chặn.

## Clarify

- TP-D01 · TIER_INTERNAL_V1 dùng STANDARD 0, SILVER 100, GOLD 300, PLATINUM 600, ngưỡng bao gồm. Chọn ngưỡng cao nhất đã đạt. Không reset/hết hạn. PLATINUM có next_tier null, remaining_points "0", progress_bps 10000.
- TP-D02 · Qualifying points là tổng EARN đủ điều kiện từ ledger 008. Trong 009 ba tổng bằng nhau do ledger chỉ có EARN. Refunds 010 sẽ cộng reversal hợp lệ của EARN vào phép tính qualifying, giữ dữ liệu nguồn/policy snapshot và thống nhất quy tắc lifetime/balance riêng.
- TP-D03 · Progress đo trong khoảng từ ngưỡng hạng hiện tại đến hạng kế, floor đến basis point nguyên. Số chính xác dạng chuỗi và BigInt. INACTIVE giữ kết quả xếp hạng, membership_eligible false.
- TP-D04 · Policy quyền lợi nội bộ. Các tính năng hiển thị hiện có là dùng được khi ACTIVE. Gợi ý ưu đãi, voucher và vận hành có nhãn phụ thuộc. Ý tưởng riêng có nhãn dự kiến. Không áp dụng giảm giá, phát voucher, giữ phòng, checkout muộn hoặc thay đổi giá/phí.
- TP-D05 · Dùng opt-in include_tier=true trên GET Loyalty để giữ response 008 và lấy snapshot thống nhất. Không migration hoặc ghi hạng.

## Requirements

| FR | Yêu cầu |
| --- | --- |
| FR-01 | Xếp hạng theo qualifying points chính xác, ngưỡng bao gồm, có current/next/remaining/progress. |
| FR-02 | Đọc state Membership và qualifying cùng snapshot với balance, lifetime và history, không ghi/cache hạng. |
| FR-03 | Policy versioned duy nhất ở BE và catalog quyền lợi có trạng thái rõ. |
| FR-04 | Giữ ownership và quyền đọc own/staff; no-store, envelope và trace ID. |
| FR-05 | UI khách và staff hiển thị hạng, điểm, tiến độ và quyền lợi, kèm lịch sử và responsive. |
| FR-06 | Giữ behavior payment/ledger và 72 case baseline. |

## Acceptance criteria

| AC | Điều kiện đạt |
| --- | --- |
| AC-01 | 0/99 STANDARD, 100/299 SILVER, 300/599 GOLD, 600 PLATINUM. |
| AC-02 | Điểm vượt MAX_SAFE_INTEGER chính xác. Progress theo phần của hạng, điểm thiếu đúng và max có null next. |
| AC-03 | Hạng sau legitimate payment tự phản ánh ở lần đọc; failed và replay không cộng hoặc nâng trùng. |
| AC-04 | Membership INACTIVE giữ hạng/lịch sử với eligibility false; kích hoạt lại giữ dữ liệu và eligibility true. |
| AC-05 | Own chưa tham gia null; scoped JWT, staff theo matrix, input sai bị từ chối, không có route mutation. |
| AC-06 | Tổng điểm, history, qualifying và eligibility từ một statement; dữ liệu 008 tiếp tục không đổi nếu bỏ query opt-in. |
| AC-07 | Catalog có đủ bốn hạng, trạng thái quyền lợi đúng, không thay đổi booking, payment, voucher hoặc service order. |
| AC-08 | UI khách và Admin đọc dữ liệu thật, loading/empty/error/retry, progress, bảng so sánh, lịch sử và 360/1280 px. |
| AC-09 | Windows syntax/full suite/build, runtime 72 case 001–008 và case mới có bằng chứng. |

## Scope

Derived read model trong Booking/Commerce, không expiry, redemption, reversal, manual rank, discount, voucher issuance, settlement, notification hoặc microservice mới. [Technical plan](plan.md) · [Traceability](test-matrix.md)
