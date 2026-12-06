# Feature specification · Invoices 011

**Owner** Hiền. Phạm vi phát triển nội bộ. Policy chính thức và tích hợp giữ PROPOSED.

## User stories

- US1 Staff tra cứu, xem trước và chủ động phát hành chứng từ tiền phòng MOCK.
- US2 Khách xem danh sách, chi tiết, chứng từ liên quan và in hoặc lưu PDF từ trình duyệt.
- US3 Chứng từ điều chỉnh theo refund truy vết được và giữ nguyên bản gốc.

| FR | Yêu cầu |
| --- | --- |
| FR-01 | Phát hành ROOM_PAYMENT từ payment MOCK/VND SUCCEEDED. |
| FR-02 | Mã duy nhất do PostgreSQL cấp. Cùng payment trả lại bản gốc đã phát hành. |
| FR-03 | Snapshot bất biến, tiền từ payment, ngày giao dịch khác ngày cấp, booking fields lấy lúc phát hành. |
| FR-04 | Một REFUND_ADJUSTMENT cho mỗi refund có bản gốc; cả hai thứ tự thao tác được hỗ trợ nguyên tử. |
| FR-05 | Reconciliation tách giá trị bản gốc, khoản hoàn và net; Billing và Loyalty giữ nghiệp vụ hiện có. |
| FR-06 | Own/staff/write theo JWT và RBAC. GET chỉ đọc, no-store, lịch sử có thứ tự ổn định. |
| FR-07 | UX staff tra cứu/xác nhận/đối chiếu, customer có list/detail và điểm vào từ booking. |
| FR-08 | In bằng trình duyệt, khổ A4 và nhãn MOCK, bỏ giao diện điều hướng. |
| FR-09 | Migration additive qua clean/upgrade/rerun và hồi quy 85 case trước. |

## Acceptance criteria

| AC | Điều kiện |
| --- | --- |
| AC-01 | MANAGER/ADMIN phát hành payment thành công đúng snapshot. PENDING/FAILED và input thừa bị từ chối. |
| AC-02 | Hai yêu cầu đồng thời hoặc retry cùng payment nhận cùng UUID/mã. |
| AC-03 | Bản gốc tồn tại sau thay đổi dữ liệu hiện tại, refund hoặc reload; mã, tiền và thời điểm giữ nguyên. |
| AC-04 | Refund sau invoice tạo adjustment cùng transaction; refund trước invoice phát hành cả hai cùng transaction. |
| AC-05 | Race và lỗi ghi adjustment không để trạng thái thiếu chứng từ hoặc side effect một phần. |
| AC-06 | Truy vết nguồn refund/payment, net bằng gross trừ refund, Loyalty chỉ đảo một lần. |
| AC-07 | Own legacy USER không đọc được chứng từ khác chủ. RECEPTIONIST chỉ đọc staff. GET không cấp chứng từ. |
| AC-08 | Staff lọc, xem trước, xác nhận và phục hồi mất phản hồi; khách mở từ booking, list/detail, loading/empty/error/retry. |
| AC-09 | UI 360/1280 và print media Chromium chỉ hiện chứng từ, nhãn MOCK và bảng tiền. |
| AC-10 | Clean/upgrade/rerun giữ nguyên Commerce và không backfill chứng từ. |
| AC-11 | Full regression, syntax và production build; 85 ca baseline chạy thực. |

Ngoài phạm vi gồm hóa đơn điện tử thuế, chữ ký số, final settlement, PDF server, email, partial refunds, ưu đãi và ghi nhận doanh thu.
