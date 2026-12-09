# Feature Specification: 004 Service Order Management

**Branch** `codex/004-service-order-management` · **Owner** Hiền.

## User Scenarios & Testing

### User Story 1 · Staff theo dõi đơn (P1)

- **AC-01** RECEPTIONIST, MANAGER và ADMIN xem staff list/detail. CUSTOMER/legacy USER, SUPPORT, HOUSEKEEPING bị 403; không JWT nhận 401.
- **AC-02** Tìm theo order UUID hoặc phần mã booking; lọc status và từ/đến ngày tạo theo giờ khách sạn; phân trang ổn định và giữ count khi trang rỗng. Input sai nhận 400.
- **AC-03** Staff xem snapshot tên dịch vụ/giá, mã booking, thời gian stay và UUID khách. Audit hiển thị actor, thời điểm, trước/sau và lý do hủy. Không trả credential hoặc idempotency key.

### User Story 2 · Staff xử lý đơn (P1)

- **AC-04** Cho `PLACED → CONFIRMED → IN_PROGRESS → COMPLETED`; hủy từ PLACED hoặc CONFIRMED, lý do 3–300 ký tự. Từ chối nhảy bước và state terminal.
- **AC-05** Tiếp nhận/bắt đầu cần booking CONFIRMED trước ngày checkout. Cho hủy khi mất eligibility; cho hoàn thành đơn đã bắt đầu. Không cập nhật booking, payment, giá hoặc outbox.
- **AC-06** Cùng key/actor/payload nhận đúng transition đã ghi kể cả sau cập nhật khác. Key trùng/khác intent hoặc version cũ nhận 409. Hai tác vụ cùng version chỉ có một winner và một audit entry.
- **AC-07** UI cho xem trước hành động trong dialog, chặn gửi trùng, giữ action context để retry khi lỗi mơ hồ và tải lại sau conflict. Có loading/empty/error/retry và dùng được ở 360/1280 px.

### User Story 3 · Khách theo dõi đơn (P2)

- **AC-08** Own list có phân trang và lọc trạng thái. Own receipt 003 tiếp tục hoạt động và hiển thị trạng thái hiện tại. Đơn của người khác vẫn 404. Khách không xem staff audit hoặc xử lý đơn.
- **AC-09** 003 create/replay giữ snapshot và wire fields; H02/H12, booking total và payment không đổi.

### Edge Cases

Audit failure rollback cả state. Replay đọc kết quả event gốc trước khi xét version/state/eligibility mới. Booking hoặc service thay đổi sau khi đặt không sửa snapshot. Từ ngày đến tính cả ngày. Thiếu tên/email do Booking không sở hữu; staff nhận UUID khách và metadata booking.

## Requirements

### Functional Requirements

| ID | Yêu cầu |
| --- | --- |
| FR-001 | Tách quyền staff manage và own theo Platform, xác minh JWT, giữ ownership. |
| FR-002 | Staff list/detail có search, filter ngày/status, pagination ổn định và projection cần thiết. |
| FR-003 | Chỉ chuyển trạng thái theo state machine; bảo vệ terminal, eligibility và lý do hủy. |
| FR-004 | Version matching, idempotent transition và atomic audit với actor/time. |
| FR-005 | Khách xem list và receipt đơn own với trạng thái hiện tại, không đọc audit staff. |
| FR-006 | UI CloudStay có dialog, states, retry và responsive cho staff/khách. |
| FR-007 | Giữ 003, H02/H12, price snapshot và invariants booking/payment. |

### Key Entities

ServiceOrder, Booking, ServiceOrderTransition. Người dùng chỉ tham chiếu bằng UUID từ JWT hoặc owner lưu sẵn.

## Success Criteria

- **SC-001** Staff tra và tiếp nhận một PLACED order, audit xác định đúng người, thời điểm và state.
- **SC-002** Cùng intent không tạo audit trùng; yêu cầu stale không ghi đè thay đổi đã nhận.
- **SC-003** Khách tìm thấy và theo dõi đơn của mình trên desktop/mobile; thiếu quyền không thấy dữ liệu staff.

## Assumptions

State machine trên, cutoff ngày Asia/Ho_Chi_Minh tương thích 003, lý do hủy, metadata khách tối thiểu và giới hạn phân trang là mặc định đảo ngược, `PROPOSED` cho tích hợp nhóm. Hiền cho phép triển khai nội bộ; không đại diện duyệt của nhóm. Không quản trị catalog, sửa giá, billing, payment, refunds, invoices, vouchers, promotions, membership, loyalty, revenue, sự kiện mới hoặc Milestone 005.

## Clarifications

- Dùng cutoff 003 khi tiếp nhận/bắt đầu. Hoàn thành được phép sau khi đã bắt đầu; hủy chỉ trước khi bắt đầu và cần lý do.
- Quản lý dùng permission services.manage. CUSTOMER/legacy USER dùng own; ADMIN còn phải tuân owner ở own route.
- Search theo mã booking hoặc UUID đơn. Giữ UUID khách trong staff projection và không mở thêm quyền Identity.
- Không phát SERVICE_ORDER_UPDATED vì chỉ có contract dự kiến, thiếu constraint/validator thực thi.
