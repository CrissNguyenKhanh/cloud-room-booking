# Đặc tả 008 · Loyalty Points

**Owner** Hiền · **Nhánh** `codex/008-loyalty-points` · **Phạm vi** phát triển nội bộ.

## User scenarios & testing

- **US1 · Tự tích điểm (P1).** Thành viên ACTIVE thanh toán tiền phòng MOCK thành công. Điểm áp dụng tỷ lệ do Booking quyết định. Kiểm độc lập với nhiều booking, retry, concurrent payment và payment thất bại.
- **US2 · Xem và đối chiếu điểm (P1).** Khách xem số dư, tổng đã tích và lịch sử của mình, kể cả khi INACTIVE. Kiểm độc lập với ledger rỗng, liên tiếp nhiều trang và số dư lớn.
- **US3 · Staff tra cứu (P2).** Manager/Admin xem lịch sử của hồ sơ được chọn từ trang chi tiết Membership. Kiểm independent role matrix và projection.

## Clarifications

- LP-D01 · Chính sách **nội bộ**, chưa duyệt nhóm. `ROOM_MOCK_V1` có hiệu lực tham chiếu từ 00:00 06/12/2026 (UTC+7) và chỉ áp dụng khi migration đã hoạt động. 10.000 VND tiền phòng hợp lệ lấy 1 điểm, làm tròn xuống từng payment. Điểm MOCK phục vụ kiểm thử.
- LP-D02 · Payment đủ điều kiện khi từ PENDING sang SUCCEEDED, MOCK/VND, đúng booking, owner và tiền phòng snapshot, booking chưa hủy, paid_at từ mốc chính sách và từ ngày tham gia. Membership ACTIVE tại lần đọc có khóa trong trigger. Nếu enrollment chưa commit khi truy vấn Membership, coi là chưa tham gia. Nếu status update giữ khóa trước, trigger chờ và đọc trạng thái thắng khóa. Nếu trigger có khóa trước, status update chờ transaction payment.
- LP-D03 · Trigger và ledger cùng transaction H02. Lỗi ghi ledger rollback cả lần finalize. Attempt đã chuẩn bị vẫn PENDING theo H02 và đi qua recovery có sẵn, không xuất success thiếu điểm.
- LP-D04 · Read-only API tách profile 007, count/balance/history từ cùng snapshot. Chỉ staff có quyền xem, không có quyền điều chỉnh. Giữ ledger append-only; reversal là thiết kế milestone hoàn tiền sau.

## Requirements

| FR | Yêu cầu |
| --- | --- |
| FR-01 | Chỉ payment tiền phòng MOCK, VND và đúng snapshot đủ điều kiện được tính điểm. |
| FR-02 | Dùng trạng thái Membership tại lần finalize được tuần tự hóa, không hồi tố. |
| FR-03 | Ghi ledger và payment thành công nguyên tử, một nguồn earn mỗi payment. |
| FR-04 | Ledger bất biến, giữ snapshot rate/version, nguyên VND và điểm chính xác, có đường mở rộng reversal. |
| FR-05 | Customer own và staff đọc quyền riêng, cùng snapshot balance, tổng và history phân trang. |
| FR-06 | UI mở rộng Membership, hiện policy, số dư, lịch sử, ngày/nguồn, loading/empty/error/retry, responsive. |
| FR-07 | Migration versioned thuộc Booking, giữ API H02 và regression 001–007. |

## Acceptance criteria

| AC | Tiêu chí |
| --- | --- |
| AC-01 | Thành viên ACTIVE nhận floor(amount/10000) với nhiều booking. Dưới ngưỡng không có dòng earn. |
| AC-02 | Guest membership, INACTIVE, trước joined_at/trước policy, phí dịch vụ, PENDING/FAILED/late recovery không cộng điểm. |
| AC-03 | Duplicate replay và competing finalize trả tối đa một earn theo payment ID. |
| AC-04 | Enrollment race, deactivate trước/sau khóa và reactivate có kết quả theo thứ tự khóa đã đặc tả. |
| AC-05 | Lỗi ghi ledger rollback payment success và giữ attempt PENDING. Stale recovery giữ FAILED và chỉ attempt mới thành công mới ghi điểm. |
| AC-06 | Ledger lưu amount/rate/version chính xác, kiểm unique source, append-only, FK nội bộ và CHECK giá trị. |
| AC-07 | BIGINT payment chia nguyên chính xác, SUM và pagination trùng snapshot, không làm tròn số dư khi vượt giới hạn Number. |
| AC-08 | Own scoped user, staff MANAGER/ADMIN, chủ thể/role/JWT sai bị chặn, read-only và no-store. |
| AC-09 | History thứ tự created_at/id, exact DTO, không lộ payment key hay provider reference. |
| AC-10 | Customer thấy điểm thật, failed/inactive không tăng, reload/retry không trùng, kích hoạt lại tiếp tục tích và thấy lịch sử đã có. |
| AC-11 | Admin thấy lịch sử và số dư, loading/empty/error/retry, 360/1280 px. |
| AC-12 | Clean/upgrade/rerun 011 bảo toàn Booking, Payments, Orders, Billing và Membership, không backfill. |
| AC-13 | Local full suite, build và runtime 61 case 001–007 giữ kết quả. |

## Key entities và phạm vi

Membership, payment tiền phòng, dòng ledger earn. Không đổi điểm, hoàn tiền, điều chỉnh, hết hạn, tier, quyền lợi, gateway, checkout, invoice, voucher, promotion hoặc event. Thành công khi có bằng chứng liên kết policy, ledger, payment và browser theo commit.
