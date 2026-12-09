# Đặc tả Milestone 002 — H12 Service Catalog

**Ngày** 06/12/2026 · **Trạng thái** `DRAFT` · **Gate 1** `NOT READY` · **Phụ trách đề xuất** Hiền, Commerce & Membership

**Đầu vào** Yêu cầu H12 Phase 1 và [constitution CloudStay 2.0](../../.specify/memory/constitution.md). Xem [baseline audit](baseline-audit.md), [API contract đề xuất](api-contract.md), [decision register](gate-1-decisions.md) và [requirements checklist](checklists/requirements.md).

## User scenarios và phạm vi

Khách xem danh mục dịch vụ khách sạn và biết tên, hình, mô tả, giá, đơn vị tiền tệ và trạng thái khả dụng của từng dịch vụ. Phase 1 cung cấp một danh sách chỉ đọc, dùng design system CloudStay. Đề xuất khách chưa đăng nhập cũng mở được mục **Dịch vụ**. H12 có đặc tả và tiêu chí nghiệm thu riêng, dùng chính sách môi trường Node/npm Windows và PostgreSQL test đã cấp.

Ngoài phạm vi H12 gồm đặt dịch vụ, quản lý đơn dịch vụ, thanh toán, phụ phí booking, quản trị danh mục, membership và loyalty. Tìm kiếm, lọc, phân trang, trang chi tiết, quản lý tồn kho theo giờ và upload ảnh cũng nằm ngoài danh sách read-only của Phase 1.

| Story | Ưu tiên | Hành trình | Kiểm tra độc lập |
| --- | --- | --- | --- |
| US-01 | P1 | Là khách đang cân nhắc lưu trú, tôi muốn duyệt dịch vụ, đọc giá và biết dịch vụ nào đang có. | Mở mục Dịch vụ ở browser chưa đăng nhập. Dùng DB test có dịch vụ khả dụng, dịch vụ tạm ngưng và giá 0. Kiểm AC-01–AC-04. |
| US-02 | P1 | Là khách dùng điện thoại hoặc mạng không ổn định, tôi muốn biết danh mục đang tải hay tải lỗi và có thể thử lại. | Trì hoãn response, trả danh mục rỗng, gây network/HTTP error, thử lại và kiểm ở mobile/desktop. Kiểm AC-05–AC-09, AC-13. |
| US-03 | P1 | Là khách đọc lại danh mục, tôi muốn thấy dữ liệu chính thức của khách sạn với cách hiển thị an toàn và nhất quán. | Thay đổi fixture bởi người có quyền trên DB test, reload, kiểm nội dung, thứ tự ổn định và bề mặt chỉ đọc. Kiểm AC-02, AC-10–AC-13. |

## Functional requirements

| ID | Yêu cầu | AC |
| --- | --- | --- |
| FR-001 | Khách có thể mở danh mục read-only từ điều hướng CloudStay hoặc URL trực tiếp. Phương án `PROPOSED` dùng trang `/services`, nhãn **Dịch vụ** và quyền đọc public. | AC-01, AC-10 |
| FR-002 | Danh mục real mode lấy dữ liệu công khai từ Booking Service và hiển thị `name`, hình hoặc fallback, `description`, giá, `currency`, `availability_status` của từng bản ghi. Dữ liệu seed/fixture cho đường tích hợp phải đi qua backend. | AC-02, AC-12, AC-13 |
| FR-003 | Dùng số tiền backend và mã tiền tệ kèm theo. Dự thảo Phase 1 dùng giá nguyên không âm, `VND`, trong đó `0` là giá hợp lệ. `AVAILABLE` và `UNAVAILABLE` đều xuất hiện với nhãn chữ tương ứng, H12 standalone không có CTA đặt. Khi tích hợp 003, chỉ mục AVAILABLE có liên kết mở luồng đặt dịch vụ. Danh mục không có CTA thanh toán. | AC-03, AC-04, AC-13 |
| FR-004 | UI phân biệt đang tải, có dữ liệu, rỗng và lỗi. Khách có thể chủ động thử lại khi lỗi. Mock/offline không có nguồn catalog thật thì hiển thị trạng thái không tải được và không tự gọi Render hoặc tạo danh mục giả. | AC-05, AC-06, AC-07, AC-13 |
| FR-005 | Hiển thị ảnh được nhóm duyệt. Khi URL thiếu hoặc ảnh lỗi, giữ khung ảnh với placeholder chung và giữ nguyên các trường khác của dịch vụ. | AC-02, AC-08, AC-11 |
| FR-006 | Giữ layout, typography, spacing và controls của CloudStay. Danh sách đáp ứng mobile/desktop, đọc được bằng bàn phím và không dùng màu làm tín hiệu duy nhất của trạng thái. | AC-04, AC-09 |
| FR-007 | Catalog chỉ công khai projection của dữ liệu hiển thị. Dùng `/api/v1`, quy ước lỗi và `X-Request-Id` hiện tại. Render name/description dạng văn bản. Nguồn ảnh phải hợp lệ và được duyệt. | AC-07, AC-10, AC-11, AC-13 |
| FR-008 | Backend trả một danh sách với thứ tự ổn định cho cùng dữ liệu. Frontend dùng list endpoint khi vào trang, reload hoặc retry và lấy URL ảnh từ bản ghi. Số lời gọi catalog không tăng theo số thẻ. | AC-02, AC-12 |

## Acceptance criteria

| ID | Điều kiện và thao tác | Kết quả kiểm chứng |
| --- | --- | --- |
| AC-01 | Ở browser chưa đăng nhập, mở mục **Dịch vụ** từ điều hướng hoặc nhập trực tiếp `/services`. | Trang catalogue tải mà không chuyển sang login. Mục điều hướng dùng được trên desktop/mobile. |
| AC-02 | Đích PostgreSQL test có ít nhất hai fixture đã duyệt. Mở browser real mode và đối chiếu response HTTP. | Mỗi thẻ dùng đúng tên, ảnh/fallback, mô tả, giá, currency và trạng thái từ BE. Kết quả thuộc đúng fixture chứ không lấy từ nguồn dữ liệu FE. |
| AC-03 | Backend trả một dịch vụ giá 0 VND và một dịch vụ giá dương VND. | Giá hiển thị đúng số và đơn vị VND ở cả hai. Giá 0 không bị xem là thiếu hoặc dùng giá mặc định. |
| AC-04 | Danh mục có `AVAILABLE` và `UNAVAILABLE`. | Cả hai mục được liệt kê. Có nhãn chữ phân biệt “Đang khả dụng” và “Tạm không khả dụng”, kể cả khi bỏ màu. H12 standalone không có nút đặt. Bản tích hợp 003 có liên kết Đặt dịch vụ đúng mục AVAILABLE, mục UNAVAILABLE không có. Mở danh mục không tạo đơn hoặc payment. Cả hai phạm vi đều không có CTA thanh toán. |
| AC-05 | Giữ GET đang chờ rồi trả danh sách thành công. | UI hiển thị loading trong lúc chờ và danh sách sau phản hồi. Empty/error không xuất hiện trước kết quả. |
| AC-06 | API trả `200 { "data": [] }` cho DB test không có catalog. | UI báo danh mục chưa có dịch vụ, không hiện thẻ minh họa như dữ liệu thật. |
| AC-07 | GET gặp network error, timeout hoặc lỗi HTTP. Sau đó khôi phục server và bấm **Thử lại**. Kiểm thêm phản hồi đến muộn sau khi khách rời/mở lại trang. | UI hiện error state có nút thử lại. Bấm thử lại phát GET mới và chuyển sang kết quả hợp lệ. Phản hồi cũ không ghi đè lần tải mới. Lỗi BE giữ error envelope và request ID. |
| AC-08 | Một item có `image_url: null`. Item khác có URL ảnh HTTPS được duyệt nhưng ảnh lỗi tải. | Placeholder hiển thị cho mỗi ảnh hỏng/thiếu, khung không vỡ và tên, giá, mô tả, trạng thái vẫn đọc được. |
| AC-09 | Kiểm tra ở chiều rộng 360 px và 1280 px, điều hướng bằng bàn phím. | Nội dung chính không tràn ngang, chữ và giá đọc được, thứ tự focus hợp lý và nút retry có focus nhìn thấy. Thẻ giữ phong cách CloudStay. |
| AC-10 | Gọi `GET /api/v1/services` không JWT. Gọi thử method ghi vào cùng path. | GET public chỉ trả trường công khai. Method ghi không có route H12 và không thay đổi DB. |
| AC-11 | Dữ liệu mô tả chứa ký tự đánh dấu. Payload bất thường có URL ảnh không được phép. | Mô tả hiện dạng chữ. URL ảnh bị từ chối ở lớp kiểm tra và dùng fallback phía UI. Không có thông tin nội bộ hoặc secret trong response. |
| AC-12 | Tải danh mục hai lần với cùng fixture. Sau đó owner cập nhật duy nhất một fixture được phép trên DB test và khách reload. | ID và thứ tự giữ nguyên khi dữ liệu không đổi. Reload đọc giá/trạng thái mới qua list endpoint. Network không có GET catalog theo từng thẻ. |
| AC-13 | Adapter nhận JSON sai envelope hoặc thiếu trường bắt buộc, có giá/currency/status sai. Thử riêng khi bật mock/offline. | Dữ liệu sai hiển thị error thay vì giả thành empty, giá 0 hoặc trạng thái khả dụng. Mock/offline không sinh danh mục thay thế và không gọi Render ngầm. |

## Phạm vi tích hợp đã đối chiếu

Hiền duyệt phạm vi phát triển nội bộ của bản tích hợp 001–005. Xem [change record H12/003](changes/catalog-ordering-integration.md).

## Data requirements

Đề xuất bảng **`booking.hotel_services`** trong Booking Service, độc lập với `booking.rooms` và `booking.bookings`. Frontend đọc dữ liệu theo [API contract](api-contract.md) qua HTTP.

| Trường | Dự thảo quy tắc |
| --- | --- |
| `id` | UUID, khóa chính và ID ổn định cho từng dịch vụ. |
| `name`, `description` | Văn bản bắt buộc, cắt khoảng trắng ở hai đầu, không được rỗng. Đề xuất tối đa 120 và 1.000 ký tự tương ứng. |
| `image_url` | Một URL HTTPS công khai của ảnh đã duyệt hoặc `null`. Chuẩn hóa giá trị rỗng thành `null` khi nạp dữ liệu. Bản ghi hiển thị fallback nếu ảnh không dùng được. Fixture nghiệm thu cần có ảnh hợp lệ để chứng minh happy path. |
| `price_amount`, `currency` | `integer` PostgreSQL không âm, tiền VND nguyên từ 0 đến 2.147.483.647. `currency` cố định `VND` ở Phase 1. FE kiểm giá hợp lệ trước khi dùng formatter. |
| `availability_status` | Giá trị rõ ràng `AVAILABLE` hoặc `UNAVAILABLE`, phản ánh tình trạng công bố của dịch vụ, không hàm ý đặt được slot hay tồn kho theo ngày. |

Danh mục dự kiến sắp xếp theo `name ASC`, rồi `id ASC` để ổn định với tên trùng. Khi được duyệt, thay đổi schema dùng migration SQL có phiên bản do Booking Service sở hữu, số migration phối hợp theo baseline được chọn. Chưa cần FK, event hoặc bảng đơn dịch vụ.

## Security và edge cases

- Chỉ công khai các dòng được duyệt đưa vào danh mục và các trường trong contract. Quyền viết fixture thuộc operator/owner đã được nhóm cấp. Danh mục không nhận thông tin user, giá từ FE hoặc secret.
- Mô tả dài và ký tự đặc biệt hiển thị dạng chữ. Ảnh chỉ dùng URL HTTPS từ nguồn ảnh được duyệt, không dùng URL ký số chứa credential hoặc URL nội bộ. Dùng placeholder nếu thiếu, sai policy hoặc tải lỗi.
- Nếu retry nhanh hoặc rời trang khi request đang chờ, phản hồi cũ không được ghi đè kết quả của lần tải mới. Danh mục rỗng, API lỗi và `UNAVAILABLE` là ba tình huống riêng.
- Dùng unit/HTTP tests và FE build cho kiểm tra local. Browser real mode và PostgreSQL test được cấp là bằng chứng nghiệm thu dữ liệu thật. Docker/cloud verification phối hợp với Thạch.

## Clarifications và tiêu chí thành công

- Đã làm rõ phạm vi Phase 1 là chỉ đọc, giữ design system và lấy dữ liệu từ BE. Các hành trình lỗi có expected result riêng.
- H12-D01 đến H12-D03 chờ nhóm xác nhận. Đề xuất Booking Service, access public, hiển thị dịch vụ tạm ngưng, VND và nội dung/nguồn ảnh do owner cung cấp. [Decision register](gate-1-decisions.md)
- Nghiệm thu có bằng chứng cho AC-01 đến AC-13, gồm browser thực với ít nhất một ảnh hợp lệ, placeholder lỗi và trạng thái từ PostgreSQL test, cùng đối chiếu route/error contract. Gate 1 `NOT READY` để mở plan khi còn quyết định bắt buộc chờ duyệt.
