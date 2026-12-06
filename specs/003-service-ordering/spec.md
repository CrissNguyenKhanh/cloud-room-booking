# Feature Specification: 003 Service Ordering

**Feature Branch** `codex/003-service-ordering` · **Owner** Hiền · **Status** Đặc tả phát triển độc lập.

## User Scenarios & Testing

### User Story 1 - Đặt một dịch vụ cho booking của mình (P1)

Khách chọn dịch vụ đang khả dụng, chọn booking trong danh sách đủ điều kiện, nhập số lượng, xem giá VND dự kiến rồi xác nhận.

**Independent Test** Một khách có booking hợp lệ đặt một dịch vụ AVAILABLE từ danh mục và thấy mã, số lượng, đơn giá và tổng lúc đặt.

- **AC-01** Từ catalog tích hợp, liên kết của mục AVAILABLE mở đúng form theo ID dịch vụ. Truy cập form yêu cầu phiên hợp lệ. Với booking xác nhận của khách và dịch vụ AVAILABLE, xác nhận lần đầu tạo một đơn `PLACED` và mở kết quả do backend trả.
- **AC-02** Booking thiếu hoặc của người khác trả 404 như nhau. Booking của khách đã hủy hoặc đã đến ngày checkout bị từ chối, không tạo đơn.
- **AC-03** Dịch vụ thiếu trả 404. Dịch vụ UNAVAILABLE không có nút đặt và backend từ chối nếu trạng thái đã đổi.
- **AC-04** Chỉ nhận số lượng nguyên từ 1 đến 10. Giá, tiền tệ, tổng, trạng thái hoặc ID người dùng do client thêm vào bị từ chối.
- **AC-05** Tổng là giá VND nguyên từ backend nhân số lượng, kể cả giá 0 và cận trên. Nếu giá đổi sau khi mở form, kết quả hiển thị giá thực tế và thông báo khác dự kiến.
- **AC-06** Khách thấy loading, lỗi và trường hợp thiếu booking đủ điều kiện. Có thể chọn từ các trang booking. Trước khi gửi, màn hình hiển thị bước xác nhận. Luồng dùng được trên desktop/mobile.

### User Story 2 - Xác nhận kết quả sau retry hoặc reload (P1)

Khách cần biết đơn có được tạo khi phản hồi mất, khi bấm nhanh hoặc khi đăng nhập lại sau hết phiên.

**Independent Test** Mất phản hồi của lần gửi đầu, reload và gửi lại cùng yêu cầu. Nhận đúng đơn cũ.

- **AC-07** Bấm hai lần trong khi gửi chỉ phát một POST từ UI. Cùng key/payload gửi đồng thời hoặc gửi lại chỉ có một đơn, trả ID cũ, kể cả sau khi dịch vụ hay booking đổi.
- **AC-08** Key cũ với booking, dịch vụ hoặc quantity khác trả 409. Một key mới chỉ được tạo khi có ý định mới hoặc lỗi chắc chắn chưa ghi.
- **AC-09** Timeout/network/5xx/phản hồi không hợp lệ giữ intent. Retry do khách chọn, gửi đúng key và body cũ. Reload hoặc đăng nhập lại cùng khách trong tab giữ intent. Phiên khách khác không đọc intent/kết quả cũ.

### User Story 3 - Đọc lại xác nhận của chính mình (P2)

Khách mở lại liên kết xác nhận và xem snapshot của đơn đã đặt.

**Independent Test** Reload trang xác nhận và đọc từ API bằng owner. Người khác dùng cùng mã nhận 404.

- **AC-10** Owner đọc được xác nhận bằng ID. Snapshot không thay đổi sau khi đổi giá/tên dịch vụ. Đọc thiếu ID hoặc đơn người khác trả 404 và không tiết lộ owner.
- **AC-11** Route yêu cầu JWT và quyền đặt own. CUSTOMER/legacy USER và ADMIN theo quyền hiện có; mọi role vẫn phải sở hữu booking/đơn. Staff ngoài quyền nhận 403. Session hết hạn quay lại luồng đăng nhập an toàn.
- **AC-12** GET danh mục H12 vẫn chỉ đọc, không tạo đơn/payment. Trang catalog không có CTA thanh toán. H12 standalone giữ phạm vi đọc. Payment MOCK H02 tiếp tục hoạt động. Đơn mới không cập nhật giá phòng, booking, payment hay outbox.

### Edge Cases

Checkout tính theo ngày khách sạn; đúng ngày checkout đã qua cửa sổ đặt. Hai yêu cầu độc lập dùng key khác có thể tạo hai đơn hợp lệ. Replay không kiểm lại giá, availability hoặc eligibility sau khi đã tìm thấy đơn của cùng người dùng và payload. Khi dữ liệu booking/dịch vụ thay đổi trước transaction ghi, kết quả theo trạng thái đã khóa và đọc mới nhất.

## Requirements

### Functional Requirements

| ID | Yêu cầu |
| --- | --- |
| FR-001 | Cho mở luồng đặt từ liên kết của mục AVAILABLE trong catalog tích hợp và booking CONFIRMED của mình có ngày checkout lớn hơn hôm nay tại khách sạn. |
| FR-002 | Cho chọn số lượng nguyên 1–10, hiển thị giá VND và tổng dự kiến, yêu cầu xác nhận trước khi gửi. |
| FR-003 | Backend kiểm JWT, quyền đặt own và quyền sở hữu; dùng 404 cho tài nguyên sở hữu bị thiếu hoặc thuộc người khác. |
| FR-004 | Backend đọc trạng thái và giá từ nguồn authoritative trong đơn vị công việc nguyên tử; từ chối thêm giá hoặc owner trong request. |
| FR-005 | Lưu riêng đơn PLACED với snapshot tên, đơn giá, VND, số lượng, tổng và thời gian. |
| FR-006 | Cùng owner + key + payload tạo tối đa một đơn; replay trả snapshot, mismatch trả 409. |
| FR-007 | FE giữ intent chính xác qua lỗi mơ hồ và reload, khóa double-click và dùng scope theo backend, user, service. |
| FR-008 | Cho owner đọc lại một đơn bằng ID và hiển thị đúng xác nhận, không có chức năng quản lý đơn. |
| FR-009 | Dùng thiết kế CloudStay, trạng thái loading/empty/error/success, route bảo vệ phiên và layout responsive. |
| FR-010 | Giữ H02/H12 và sự độc lập với booking total, payment, outbox; service orders dùng boundary Commerce. |

### Key Entities

- **Service Catalog Item** Dịch vụ H12 với availability và giá VND.
- **Booking** Booking đã xác nhận của chủ tài khoản, có ngày checkout dùng để xác định cửa sổ đặt.
- **Service Order** Một dịch vụ cho một booking. Chỉ có trạng thái PLACED và snapshot lúc đặt; khóa retry thuộc người đặt.

## Success Criteria

### Measurable Outcomes

- **SC-001** Đặt thành công hiển thị mã đơn, số lượng, đơn giá và tổng thực tế trong luồng chọn → xác nhận → kết quả.
- **SC-002** Hai lần gửi cùng ý định nhận đúng một mã và giá đã lưu; yêu cầu không thuộc phạm vi quyền không thấy chi tiết dữ liệu.
- **SC-003** Hiển thị 0 VND hợp lệ và kết quả trùng snapshot khi tải lại. Luồng dùng được ở 360 px và 1280 px.

## Assumptions

Mặc định cho nhánh Hiền là một dịch vụ/đơn, 1–10 đơn vị, CONFIRMED trước ngày checkout theo Asia/Ho_Chi_Minh, được đặt trước check-in, không yêu cầu phòng đã thanh toán. Không có giờ thực hiện, ghi chú, đặt chỗ theo kho hoặc giới hạn số đơn mỗi booking. Chi tiết nghiệp vụ này ở trạng thái PROPOSED cho tích hợp nhóm. Hủy booking về sau không cập nhật đơn ở milestone này.

**Ngoài phạm vi** Quản trị catalog, workflow staff, chỉnh/hủy/danh sách quản lý đơn, thanh toán, hoàn tiền, phụ phí booking, vouchers, promotions, membership, loyalty, thống kê, events và thông báo mới.

## Đối chiếu phạm vi H12

CTA do 003 cung cấp trong bản tích hợp. Quyền đặt, ownership và eligibility vẫn do Booking Service quyết định. [Change record](../002-h12-service-catalog/changes/catalog-ordering-integration.md)

## Clarifications

### Session 2026-12-06

- Quyền của khách áp dụng trên cả tạo và đọc xác nhận. Mặc định Platform cho ADMIN cùng permission và vẫn buộc ownership.
- Mốc ngày checkout loại chính ngày checkout. Thời gian hiện tại do backend quyết định khi ghi. UI lọc trước để chọn; server kiểm lại.
- Retry đúng key/payload trả đơn cũ trước mọi kiểm tra eligibility có thể đổi. Khách có thể tạo đơn mới với key mới khi đã biết kết quả của ý định trước.
- Xem đơn qua trang xác nhận và liên kết trực tiếp của một đơn. Không bổ sung list toàn bộ hoặc action quản lý.
