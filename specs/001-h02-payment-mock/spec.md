# Đặc tả Milestone 001 — H02 Payment MOCK

**Trạng thái** Dự thảo sau rà soát Gate 1 · **Ngày** 06/12/2026 · **Phụ trách** Phạm Công Hiền, Commerce & Membership

**Nguồn đặc tả đề xuất** Repo backend, thư mục `specs/001-h02-payment-mock`. FE tham chiếu đường dẫn spec tại Git SHA backend đã được duyệt. Xem [baseline audit](baseline-audit.md), [API contract](api-contract.md), [decision register](gate-1-decisions.md), [requirements checklist](checklists/requirements.md) và [roadmap](../../docs/commerce-membership-roadmap.md).

## Phạm vi

Khách đăng nhập thanh toán MOCK cho booking của mình trên trang kết quả đặt phòng. Người demo kiểm chứng được ba luồng `SUCCEEDED`, `FAILED`, và `FAILED → Thử lại thanh toán → SUCCEEDED` trên cùng booking. Tái sử dụng layout, payment panel, badge, HTTP adapter và hai endpoint payment hiện có. My Bookings phản ánh trạng thái và cho khách mở lại trang kết quả.

Ngoài phạm vi gồm cổng thanh toán thật, dữ liệu thẻ, thu tiền, refund, webhook, thiết kế lại website, media/review, H12 và milestone khác. Lần review này dừng ở Gate 1. Kế hoạch, tasks, code, migration và demo runtime thuộc các Gate tiếp theo.

## User stories

| Story | Ưu tiên | Hành trình | Kiểm tra độc lập |
| --- | --- | --- | --- |
| US-01 | P1 | Khách thấy đây là MOCK, thấy số tiền backend và thanh toán thành công. | Booking hợp lệ, kịch bản `SUCCESS`, xác nhận panel và My Bookings đọc `SUCCEEDED`, chỉ có một attempt thành công. AC-01, 02, 05, 11, 12. |
| US-02 | P1 | Khách thấy lỗi nghiệp vụ và thử lại trên cùng booking. | Booking demo mới, kịch bản `FAIL_ONCE`, thao tác hai lần qua UI và đối chiếu hai attempt theo thứ tự. AC-03, 04, 06, 13. |
| US-03 | P1 | Khách mất kết nối, reload hoặc gặp attempt ngừng giữa chừng và có thể biết trạng thái an toàn. | Làm gián đoạn phản hồi POST hoặc tiến trình provider sau khi commit, đối chiếu GET, kiểm tra key, rồi kiểm tra kết quả sau restart và recovery. AC-06, 07, 08, 15, 16, 17, 18. |
| US-04 | P1 | Khách chỉ trả tiền cho booking của mình và booking còn hợp lệ. | Dùng hai tài khoản test và một booking hủy sẵn, đối chiếu lỗi HTTP và số attempt. AC-09, 10, 11, 14. |
| US-05 | P1 | Người demo có thể lặp lại kịch bản một cách an toàn. | Reset bằng bộ dữ liệu cô lập mới và kiểm chứng các kết quả độc lập theo booking. AC-03, 04, 13. |

## Yêu cầu chức năng

| ID | Yêu cầu | AC |
| --- | --- | --- |
| FR-001 | Payment panel ghi rõ `MOCK` và “Thanh toán mô phỏng, không thu tiền thật”. Giá hiển thị lấy từ `payment.amount` hoặc `booking.total_price` trước khi có attempt, theo VND. | AC-01, AC-12 |
| FR-002 | UI phân biệt đang tải, đang gửi, `UNPAID`, `PENDING`, `SUCCEEDED`, `FAILED` và chưa xác nhận. Chỉ hiển thị kết quả nghiệp vụ từ trạng thái payment do backend trả. Lỗi HTTP, timeout và lỗi mạng có trạng thái riêng. | AC-02, AC-03, AC-07, AC-08, AC-16 |
| FR-003 | Sau `FAILED` được xác nhận cho intent hiện tại, hiển thị “Thử lại thanh toán” và tạo key mới cho attempt mới. Replay của intent cũ giữ attempt cũ. | AC-04, AC-06, AC-15 |
| FR-004 | Khóa gửi lặp trong UI. Backend giữ phạm vi key theo user, replay theo booking và bảo đảm tối đa một payment `PENDING` hoặc `SUCCEEDED` trên mỗi booking bằng transaction/constraint, kể cả khi recovery và finalize cạnh tranh. | AC-05, AC-06, AC-11, AC-14, AC-18 |
| FR-005 | Lưu một key trước POST đầu và khôi phục qua reload trong cùng tab, theo backend target, user và booking. Mỗi lần gửi lại intent chưa rõ phải có GET thành công trước và do khách chủ động dùng cùng key. Chỉ response POST xác nhận `FAILED` cho intent đang mở. Không đặt TTL xóa intent chưa rõ. | AC-07, AC-08, AC-15, AC-16 |
| FR-006 | Cả hai endpoint yêu cầu JWT và ownership. Booking đã hủy hoặc có tổng tiền không dương không thể tạo attempt. Quy tắc booking đã trả tiền giữ theo contract hiện tại. | AC-09, AC-10, AC-11, AC-12, AC-14 |
| FR-007 | Kịch bản `SUCCESS`, `FAILURE`, `FAIL_ONCE` cho kết quả xác định trên UUID fixture cấu hình tại Booking Service. `FAIL_ONCE` tính theo attempt mới đã commit, không tính replay hay rollback, và giữ kết quả qua restart. Public request giữ schema hiện tại. | AC-02, AC-03, AC-04, AC-13, AC-18 |
| FR-008 | Chế độ lỗi chỉ hoạt động khi opt-in trên instance/DB demo cô lập và cho fixture đã chỉ định. Booking khác và môi trường thường giữ mặc định `SUCCESS`. Reset dùng booking UUID mới hoặc lab đã định danh, giữ nguyên lịch sử bên ngoài. | AC-13, AC-14 |
| FR-009 | Booking Service phải phục hồi attempt MOCK stale dưới transaction và chặn ghi `SUCCEEDED` sau deadline. Cùng-key POST trả kết quả phục hồi của đúng attempt. GET giữ chỉ đọc, FE không đổi payment status và retry với key mới vẫn theo FR-003. | AC-17, AC-18 |

## Acceptance criteria

| ID | Điều kiện và thao tác | Kết quả kiểm chứng |
| --- | --- | --- |
| AC-01 | Chủ booking mở trang kết quả. | Thấy `MOCK`, thông báo không thu tiền thật và không cần dữ liệu thẻ. |
| AC-02 | Booking hợp lệ chạy `SUCCESS` và gửi một lần. | POST tạo một attempt `SUCCEEDED`, GET trả cùng ID, UI và My Bookings hiển thị đã thanh toán. |
| AC-03 | Booking demo chạy `FAILURE` và gửi một lần. | POST tạo một attempt `FAILED`, có lý do phù hợp để hiển thị. GET trả attempt đó và UI hiện lỗi nghiệp vụ dù HTTP là `201`. |
| AC-04 | Booking demo mới chạy `FAIL_ONCE`, khách nhận `FAILED` rồi bấm “Thử lại thanh toán”. | Hai lần tạo dùng hai key, hai payment ID, cùng booking. PostgreSQL có một `FAILED` và một `SUCCEEDED` theo thứ tự. |
| AC-05 | Khách double-click khi POST đầu còn xử lý. | UI phát đúng một POST. Kiểm tra đồng thời các request độc lập cho cùng booking cho thấy tối đa một attempt `PENDING` hoặc `SUCCEEDED`. |
| AC-06 | Gửi lại cùng user, booking, key sau `FAILED` hoặc `SUCCEEDED`. | HTTP `200`, cùng payment ID và kết quả, header `Idempotency-Replayed: true`, không có attempt mới. |
| AC-07 | Reload sau `PENDING`, `FAILED` hoặc `SUCCEEDED`. | Panel GET trạng thái mới nhất, My Bookings hiển thị trạng thái từ booking. Intent chưa rõ khôi phục đúng key trong cùng tab. `PENDING` cho kiểm tra lại, `FAILED` đã xác nhận cho retry, `SUCCEEDED` ẩn thao tác thanh toán. |
| AC-08 | POST timeout/mất mạng, sau đó GET trả kết quả hiện tại, `null`, hoặc lỗi. | Không tự gửi POST, không suy ra `FAILED`. GET lỗi giữ key và khóa replay. GET hợp lệ mà kết quả còn chưa rõ cho khách chủ động replay với cùng key. GET `SUCCEEDED` khóa thanh toán. |
| AC-09 | Thiếu JWT hoặc dùng JWT của người khác để GET/POST. | Thiếu JWT trả `401`. User không sở hữu nhận `404 BOOKING_NOT_FOUND`, không đọc được payment và không có attempt mới. |
| AC-10 | Chủ booking đã hủy gửi POST. | `409 BOOKING_NOT_PAYABLE`, UI không đưa thao tác thanh toán và DB không có attempt mới. |
| AC-11 | Booking đã có `SUCCEEDED`, gửi POST thủ công với key mới chưa được dùng. | HTTP `200` trả payment hiện có, không có header replay cho key mới này, không có attempt mới. UI chỉ hiển thị kết quả. |
| AC-12 | Booking có tổng dương và client gửi request hợp lệ, hoặc gửi thêm field `amount`. | Request hợp lệ dùng `booking.total_price` làm số tiền VND, giao diện khớp backend. Body có `amount` trả `400 VALIDATION_ERROR`. Nếu tổng không dương, POST chuẩn trả `409 BOOKING_NOT_PAYABLE`. |
| AC-13 | Gán các kịch bản cho fixture được cho phép, chạy song song booking ngoài danh sách, restart với cùng cấu hình và chạy lại bằng fixture mới. | Kịch bản áp dụng đúng UUID. Replay và rollback trước insert commit không tiêu hao lượt đầu `FAIL_ONCE`. Sau restart dùng lịch sử đã commit. Fixture mới lặp đúng kịch bản. Cấu hình lỗi ngoài lab bị từ chối, booking ngoài danh sách vẫn dùng `SUCCESS`. |
| AC-14 | Cùng user dùng một key cho booking hợp lệ khác, hoặc người dùng/admin hủy booking đã thanh toán. | Key sai booking trả `409 IDEMPOTENCY_KEY_REUSED`. Hủy sau `SUCCEEDED` trả `409 PAID_BOOKING_CANNOT_CANCEL`. Nếu hủy thắng trước finalize, attempt đang xử lý kết thúc `FAILED`. |
| AC-15 | Retry với key mới bị timeout, GET chỉ trả attempt `FAILED` cũ, rồi reload hoặc đăng nhập lại cùng user trong cùng tab. | Giữ key đang chờ và replay cùng key sau GET hợp lệ. User hoặc booking khác không đọc key đó. Chỉ POST tương ứng trả `FAILED` mới cho mở intent kế tiếp. Không dọn key chưa rõ khi vượt một khoảng thời gian tùy ý. |
| AC-16 | POST trả lỗi HTTP có phản hồi, ví dụ `400`/`409`, hoặc phản hồi lỗi máy chủ sau khi kết quả ghi dữ liệu chưa rõ. | UI hiển thị lỗi HTTP riêng, không chuyển sang `FAILED` nghiệp vụ. Khi chưa biết kết quả ghi dữ liệu, giữ key và yêu cầu GET thành công trước replay. Storage bị chặn không phát POST mới. |
| AC-17 | Dừng tiến trình sau khi commit `PENDING`, restart, GET rồi gửi lại cùng key trước và từ deadline 30 giây. Lặp riêng với fixture mất key. | Trước deadline giữ `PENDING`. Từ deadline, GET vẫn chỉ đọc và POST replay chuyển đúng hàng sang `FAILED`, trả `200`, cùng ID và header replay. Sau nhiều replay vẫn có cùng một attempt. Retry đã xác nhận tạo attempt mới bằng key mới. Với fixture mất key, UI chỉ đọc, thao tác vận hành trong lab phục hồi đúng payment ID và GET đọc `FAILED` đã commit. |
| AC-18 | Ép provider vượt timeout 2 giây hoặc để finalize/recovery tranh khóa ở hai phía deadline DB. | Timeout thành lỗi nghiệp vụ có lưu DB khi finalize xác nhận. Finalize thắng trước deadline giữ `SUCCEEDED`. Recovery thắng hoặc finalize đến sau deadline giữ `FAILED`. Kết quả đến muộn không ghi đè terminal. Sau một retry mới hợp lệ, DB vẫn có tối đa một `PENDING` hoặc `SUCCEEDED` trên booking. |

## Trạng thái và tình huống biên

- `UNPAID` là trạng thái booking khi chưa có attempt, tương ứng `GET` payment trả `data: null`. Attempt có `PENDING`, `FAILED` hoặc `SUCCEEDED`. Trạng thái “chưa xác nhận” mô tả tri thức của client, không phải giá trị lưu DB.
- Dữ liệu chính gồm booking do khách sở hữu và các attempt MOCK gắn với booking, gồm payment ID, trạng thái, amount và currency. Key xác định intent trong phạm vi user. GET trả attempt mới nhất của booking và không trả key.
- Nếu API đã xác nhận `PENDING`, cho kiểm tra trạng thái hoặc replay cùng key sau GET hợp lệ theo D-03. Khi mất key, UI chỉ đọc trạng thái và operator Booking có thể phục hồi payment stale trên DB test theo D-04. `SUCCEEDED` đóng luồng gửi. `FAILED` chưa xác định thuộc intent nào vẫn giữ intent đang chờ.
- Đổi booking hoặc đổi tài khoản phải tách trạng thái và key. Kết quả đến muộn của booking cũ không được ghi vào panel booking mới. Logout xóa trạng thái đang dùng và giữ intent chưa rõ ở namespace riêng của user cũ trong cùng tab. Đọc lại chỉ sau xác thực đúng user. Đóng tab hoặc xóa storage có thể mất key. Phạm vi không bao gồm đồng bộ key giữa thiết bị.
- Replay POST trên booking đã hủy tiếp tục theo thứ tự validation hiện tại. GET vẫn có thể đọc lịch sử của chủ booking. Xem [API contract](api-contract.md).

## Tiêu chí thành công

- Gate 3 có bằng chứng cho AC-01 đến AC-18. `FAILED → Retry → SUCCEEDED` chạy qua browser, HTTP adapter thật, backend HTTP và PostgreSQL thật trên cùng booking. Bằng chứng gồm commit FE/BE, kết quả theo attempt và số hàng ghi DB.
- Các lượt kiểm tra đồng thời và replay không tạo attempt ngoài dự kiến. Mỗi cuộc demo lặp lại theo fixture mới cho đúng chuỗi trạng thái đã định.

## Clarifications và quyết định tích hợp

Khánh điều phối phê duyệt theo [team ownership](../../docs/team-ownership.md). [Decision register](gate-1-decisions.md) lưu phương án đề xuất, phương án thay thế, rủi ro, FR/AC và thiết kế cho từng mục.

Tên nhánh đề xuất sau Gate 2 là `feat/h02-payment-mock-demo` trong mỗi repo có thay đổi, tách từ đúng commit được xác nhận ở D-01. Mỗi repo có PR riêng và tham chiếu cùng đặc tả.

| ID | Nội dung chờ quyết định | Trạng thái |
| --- | --- | --- |
| D-01 | Cặp `c2a1e93` + `e2bcef0` và điểm tách nhánh. | `PROPOSED` |
| D-02 | Cấu hình theo fixture UUID, định nghĩa lượt đầu và reset demo. | `PROPOSED` |
| D-03 | Phạm vi `sessionStorage`, logout và GET trước replay. | `PROPOSED` |
| D-04 | Timeout 2 giây, deadline DB 30 giây, replay phục hồi và thao tác Booking trên lab khi mất key. | `PROPOSED` |
| D-05 | Spec nguồn, constitution, scaffold và phân công Node/npm Windows, PostgreSQL test hai trục và Docker/cloud. | `PROPOSED` |

Thêm FR-009, AC-17 và AC-18 để có tiêu chí riêng cho stale recovery và race với finalize, vốn chưa được chốt ở bản Gate 1 đầu tiên. Giữ nguyên ID của FR/AC cũ, làm rõ các AC liên quan theo D-02 đến D-04.

## Kết luận Gate 1

**NOT READY** để chuyển Gate 2. Khánh và owner cần ghi quyết định D-01 đến D-05 và phân công người chịu trách nhiệm theo từng luồng. Đích DB test và quyền được xác nhận trước khi chạy các bước tích hợp. Migration và E2E thật là bằng chứng cần có trước nghiệm thu Gate 3.
