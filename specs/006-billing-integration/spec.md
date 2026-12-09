# Đặc tả 006 · Billing Integration

**Ngày** 06/12/2026 · **Nhánh** `codex/006-billing-integration` · **Owner** Hiền · **Phạm vi** phát triển nội bộ theo yêu cầu 006.

## User scenarios & testing

### US1 · Khách kiểm tra chi phí của booking (P1)

Từ chi tiết booking của mình, khách xem tiền phòng, các đơn dịch vụ đã hoàn thành, số đã thanh toán và số còn phải trả. My Bookings dùng liên kết chi tiết hiện có. Kiểm tra độc lập bằng booking chưa trả phòng và booking đã trả tiền phòng nhưng có dịch vụ mới.

### US2 · Nhân viên đối chiếu chi phí (P2)

Nhân viên có quyền xem tổng kết từ chi tiết xử lý dịch vụ hoặc danh sách booking quản trị hiện có. Kiểm tra độc lập với tài khoản nhân viên có quyền, khách khác và các role ngoài quyền.

### US3 · Tổng kết nhất quán khi dữ liệu thay đổi (P1)

Retry và reload đọc lại dữ liệu. Khi nhân viên hoàn thành dịch vụ đồng thời với việc đọc, khách thấy một ảnh chụp dữ liệu nhất quán. Kiểm tra độc lập bằng transaction có hai kết nối PostgreSQL.

## Clarifications

- Chỉ đơn `COMPLETED` tính phí, kể cả giá 0. `PLACED`, `CONFIRMED`, `IN_PROGRESS` và `CANCELLED` bị loại. Giá và tên dùng snapshot đơn đã lưu.
- Chỉ H02 `SUCCEEDED` hợp lệ ghi nhận đã trả tiền phòng. `PENDING` và `FAILED` giữ số đã trả bằng 0. 006 chưa có contract settlement phụ phí, nên phần dịch vụ thể hiện nghĩa vụ riêng chưa thu.
- Booking `CANCELLED` giữ giá phòng đã đặt để tham chiếu và tính phí phòng bằng 0. Đơn đã hoàn thành vẫn xuất hiện như nghĩa vụ dịch vụ. Phát hiện dữ liệu legacy mâu thuẫn hoặc vượt miền tiền thì trả lỗi an toàn. Giả định tích hợp checkout/cancellation cần Nam và nhóm xác nhận.
- Quyền nội bộ giữ CUSTOMER/USER và ADMIN đọc own với ownership. RECEPTIONIST, MANAGER, ADMIN có quyền đọc trên staff endpoint theo giao của `payments.read` và `bookings.read`; shared RBAC giữ nguyên. Không có quyền thu phụ phí.

## Functional requirements

| ID | Yêu cầu |
| --- | --- |
| FR-001 | Backend tính tiền phòng từ booking và khoản phòng đã trả từ H02, bảo toàn lịch sử. |
| FR-002 | Liệt kê snapshot của đơn COMPLETED, giữ cả dòng miễn phí và loại các trạng thái khác. |
| FR-003 | Trả tổng phí, đã trả và còn phải trả theo từng nhóm và toàn booking, luôn sử dụng VND nguyên an toàn. |
| FR-004 | Owner endpoint bắt buộc JWT và ownership SQL; không tiết lộ booking của người khác. |
| FR-005 | Staff endpoint chỉ đọc, dùng quyền xem hiện hành, giữ namespace sở hữu Commerce và error envelope chuẩn. |
| FR-006 | Cùng một snapshot đọc, reload/retry không ghi hoặc thu phí, không thay đổi H02, giá phòng, đơn và checkout. |
| FR-007 | FE hiển thị responsive và trạng thái đọc/loading/error/retry rõ. Nêu rõ đây là tổng kết chi phí và phí dịch vụ chưa thu. |

## Acceptance criteria

| ID | Tiêu chí |
| --- | --- |
| AC-01 | Booking chưa thanh toán, không có dịch vụ, hiển thị phí phòng gốc và phần còn phải trả đúng. |
| AC-02 | Đơn hoàn thành miễn phí hiện dòng giá 0 và không làm tăng phí; ban đầu rỗng không có dòng giả. |
| AC-03 | Một/nhiều đơn COMPLETED cộng đúng; cả bốn trạng thái còn lại đều không góp phí. |
| AC-04 | Booking H02 SUCCEEDED rồi phát sinh dịch vụ vẫn chỉ có tiền phòng đã trả; PENDING/FAILED không được tính đã trả. |
| AC-05 | Sửa tên/giá catalog sau khi đặt không đổi tên, đơn giá, số lượng hay tổng từ snapshot. |
| AC-06 | Tổng tính đúng bằng số nguyên, phơi bày số qua JSON an toàn. Input không có quyền quyết định giá; dữ liệu tiền sai hoặc tràn trả lỗi an toàn. |
| AC-07 | Owner nhận 200; người khác và UUID không tồn tại cùng 404. Khách chưa đăng nhập nhận 401; UUID sai nhận 400 với request ID. |
| AC-08 | Staff theo policy nhận 200 với projection tối thiểu; role ngoài quyền bị 403; HTTP mutation không được hỗ trợ. |
| AC-09 | Đọc trước/sau concurrent completion chỉ thấy tổng và dòng thuộc cùng snapshot; retry đồng thời không tạo thêm charge/attempt. |
| AC-10 | Reload và retry hiển thị dữ liệu thật, phân biệt khoản đã trả và còn phải trả ở 360/1280 px. |
| AC-11 | Booking đã hủy giữ giá tham chiếu và phí phòng bằng 0. Phí dịch vụ COMPLETED của booking giữ nguyên. |
| AC-12 | H02 giữ amount từ tiền phòng; 44 case runtime 001–005 vẫn PASS và không đổi checkout/Operations. |

## Key entities và phạm vi

Booking, payment MOCK và snapshot service order hiện có; response tổng kết là projection. Không tạo bảng hay migration. Phạm vi không gồm settlement dịch vụ, refund, official invoice, voucher, promotion, membership, loyalty, doanh thu, gateway hoặc thao tác checkout.

## Success criteria

Khách và staff có quyền quan sát cùng số tiền cho cùng snapshot. Dịch vụ chưa thu vẫn hiện còn phải trả kể cả khi tiền phòng đã thanh toán. Mọi phép đọc chỉ tạo response và không có tác dụng lên ledger. [Audit](baseline-audit.md) · [Plan](plan.md)
