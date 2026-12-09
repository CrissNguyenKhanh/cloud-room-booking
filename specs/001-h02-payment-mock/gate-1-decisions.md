# Gate 1 — Decision register H02 Payment MOCK

**Trạng thái hiệu lực** `APPROVED_BY_HIEN` cho triển khai độc lập · **Nghiệm thu runtime** `PENDING`

Hiền phê duyệt trực tiếp D-01–D-05 theo chỉ thị DEVELOPMENT AUTHORIZATION trong chat ngày 06/12/2026, với BE `c2a1e93` và FE `e2bcef0`. Phạm vi là nhánh phát triển độc lập, unit/HTTP tests và build. Quyết định này không đại diện cho Khánh hoặc owner khác. Tài nguyên chung, số migration chính thức, PostgreSQL/E2E và tích hợp phát hành vẫn cần xác nhận tương ứng. Các ghi nhận review cũ bên dưới là lịch sử.

`PROPOSED` là phương án chờ người có thẩm quyền xác nhận. `APPROVED` và `REJECTED` cần ghi người quyết định, ngày và tham chiếu biên bản hoặc PR. Các bảng dưới đây mô tả hành vi mục tiêu của milestone. Hiện trạng và kết quả chạy baseline nằm ở [baseline audit](baseline-audit.md).

| ID | Vấn đề | Phương án đề xuất và căn cứ | Phương án thay thế | Rủi ro còn lại | Người duyệt | Trạng thái | Ảnh hưởng |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D-01 | Chọn commit BE/FE dùng chung | `c2a1e93` + `e2bcef0`. FE dẫn đúng BE này. `c2a1e93` giữ payment core của `e49f53a` và có route media/review mà FE đã tích hợp. | `e49f53a` chỉ dùng kiểm tra payment riêng. Baseline BE khác cần diff và xác minh lại các route liên quan. | Cấu hình và runtime hai snapshot cùng PostgreSQL chưa được kiểm chứng. | Khánh, Nam, owner FE | `APPROVED_BY_HIEN` | FR-001–FR-009, AC-01–AC-18 |
| D-02 | Ai chọn kết quả demo, `FAIL_ONCE` đếm thế nào | Cấu hình server chỉ định kịch bản theo UUID fixture, bật riêng trên instance và database demo. Dùng lịch sử attempt đã commit để phân biệt lượt đầu vì tồn tại qua restart và khóa được bằng transaction hiện có. | Global toggle ảnh hưởng booking khác. Bộ đếm in-memory mất khi restart. Cột cấu hình riêng sẽ cần migration và quản trị fixture. | Gắn nhầm fixture hoặc đổi cấu hình giữa các tiến trình. Một lượt đầu bị gián đoạn vẫn tính là attempt đã commit. | Khánh, Nam, Thạch | `APPROVED_BY_HIEN` | FR-004, FR-007, FR-008 · AC-02–AC-06, AC-13, AC-18 |
| D-03 | Giữ key và xác định attempt sau mất kết nối | `sessionStorage` theo phiên tab, backend target, user và booking. GET latest trước, rồi khách chủ động replay cùng key nếu kết quả vẫn chưa rõ. Dùng chính response POST để xác nhận `FAILED` của intent. | `localStorage` phục hồi qua đóng tab nhưng tồn tại lâu và cần đồng bộ giữa tab. Thêm API tra theo key chỉ xem xét nếu replay không đáp ứng use case đã duyệt. | Mất storage hoặc mở tab độc lập có thể làm mất khả năng replay chính xác. GET vẫn thấy trạng thái booking và DB bảo vệ chống trùng. | Khánh, owner FE, Nam | `APPROVED_BY_HIEN` | FR-002–FR-005 · AC-04–AC-08, AC-11, AC-15, AC-16 |
| D-04 | Attempt mồ côi sau commit `PENDING` | Provider MOCK timeout **2 giây**, hạn finalize **30 giây** theo đồng hồ PostgreSQL. Cùng-key POST phục hồi attempt quá hạn dưới khóa và vẫn replay cùng ID. Dùng thao tác vận hành Booking giới hạn cho trường hợp mất key. | Lưu lease riêng khi có nhu cầu policy theo attempt. Tự hoàn tất khi GET, quét nền hoặc gọi lại provider đều tăng phạm vi và điều kiện đồng thời. | Bản cũ không có rào chắn deadline. Phải bảo đảm mọi process cũ dùng chung DB test đã dừng trước khi bật recovery. | Khánh, Nam, Thạch | `APPROVED_BY_HIEN` | FR-003–FR-006, FR-009 · AC-04, AC-06–AC-11, AC-14, AC-17, AC-18 |
| D-05 | Nguồn spec, Spec Kit và phân công môi trường | Giữ spec H02 trong BE, FE tham chiếu đúng SHA đã duyệt. Hiền dùng Node/npm trên Windows. Đề xuất Neon test branch hoặc hai DB PostgreSQL test riêng do nhóm cấp. Hiền/Nam kiểm chứng PostgreSQL và E2E, Thạch phụ trách Docker/CI, Render và Cloudflare Pages. | Thạch có thể cấp PostgreSQL qua Compose trên máy/runner của mình nếu cần. Tài liệu FE tiếp tục liên kết bản spec BE. | Chưa có đích và quyền DB test, owner recovery và staging đã được xác nhận. Các bước tích hợp/chạy deployment cần bằng chứng riêng. | Khánh, Thạch, Nam, owner FE | `APPROVED_BY_HIEN` | FR-001–FR-009 · AC-01–AC-18 |

## D-02 — Provider và fixture demo

| Cấu hình tại Booking Service | Kết quả trên attempt mới đủ điều kiện |
| --- | --- |
| `SUCCESS` hoặc không cấu hình | `SUCCEEDED` với mã giao dịch MOCK. Đây là mặc định cho booking ngoài danh sách demo, kể cả trong stack test. |
| `FAILURE` | `FAILED` với lý do demo ổn định. Mỗi retry chủ động bằng key mới tiếp tục `FAILED`. |
| `FAIL_ONCE` | Attempt mới đầu tiên đã commit của booking fixture nhận kết quả `FAILED`. Lần tạo attempt mới sau đó nhận `SUCCEEDED` nếu còn hợp lệ. |

- Tắt demo mặc định. Chế độ lỗi chỉ được bật với opt-in phía Booking Service, cấu hình ngoài production, instance/DB cô lập và danh sách UUID fixture hợp lệ do operator gán. Validator từ chối khởi động với cấu hình lỗi ngoài phạm vi cho phép. Public body vẫn chỉ chấp nhận `provider: "MOCK"` tùy chọn. Browser không gửi chế độ, số lần thử hoặc kết quả.
- Trong transaction chuẩn bị, khóa booking và kiểm tra key replay cùng payment đang active trước. Chỉ nhánh thực sự insert mới đọc lịch sử attempt đã commit của booking để xác định có phải lượt đầu. Truyền quyết định cho provider nội bộ. Cùng key hoặc key khác gặp `PENDING`/`SUCCEEDED` trả attempt hiện có, không gọi provider lần nữa.
- Cùng cấu hình fixture được giữ qua restart và đồng nhất giữa các process cùng DB test. Attempt insert thành công và đã commit tính là lượt đầu kể cả nếu process dừng trước khi provider chạy. Khi phục hồi attempt đó theo D-04, retry với key mới đi theo lịch sử đã có. Rollback trước commit không tiêu thụ lượt đầu.
- Reset bằng booking UUID mới của tài khoản test và cập nhật cấu hình phía server trước khi bắt đầu buổi demo mới. Giữ nguyên các attempt cũ. Khi tái tạo lab, chỉ dùng đích PostgreSQL test mới đã được nhóm cấp và xác nhận. Booking ngoài lab, Render/Neon production và DB dùng chung chưa được cấp quyền nằm ngoài quy trình.

## D-03 — Vòng đời intent phía frontend

Intent chỉ mang key ngẫu nhiên, phiên bản và thời điểm tạo để chẩn đoán. Phân vùng theo backend target hoặc mock mode, user đã xác thực và booking UUID. Tạo và lưu key đồng bộ trước POST đầu. Nếu storage bị chặn hoặc ghi thất bại, giữ chế độ chỉ đọc và báo lý do, để lần mất phản hồi vẫn có thể khôi phục intent đúng như đã cam kết. `sessionStorage` được chọn vì phục hồi qua reload trong cùng tab và không tạo nhật ký dài hạn qua tất cả các tab. `localStorage` lưu lâu hơn và cần phối hợp giữa các tab để tránh trạng thái cũ ghi đè. Tab mở qua `opener` có thể bắt đầu với bản sao storage, nhưng các bản sao vẫn độc lập, và PostgreSQL giữ quyền quyết định cuối cùng. [MDN sessionStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage)

| Trạng thái / sự kiện | Hành vi client | Vòng đời key |
| --- | --- | --- |
| Mở trang hoặc reload | Sau khôi phục auth, đọc bản ghi đúng user/booking và GET latest. Khóa nút khi GET đang chạy. | Nếu có key đang chờ, giữ nguyên trước và sau reload. |
| `UNPAID`, hoặc `FAILED` từ GET khi không có intent đang chờ | Khách chủ động bấm thanh toán hoặc thử lại sau khi GET hợp lệ. | Tạo đúng một key và lưu trước POST. Chặn double-click bằng khóa đồng bộ trong tab. |
| Trong POST | Hiển thị đang gửi. Bỏ qua kết quả của user/booking/tab generation cũ. | Dùng key đã lưu. Không sinh key qua click lặp. |
| POST timeout, network error, mất response hoặc HTTP mà ghi dữ liệu chưa rõ | Hiện chưa xác nhận. GET sau lỗi hoặc theo thao tác kiểm tra. Không suy ra `FAILED` và không tự gửi lại POST. | Giữ key. GET lỗi, kể cả auth hết hạn, tiếp tục khóa gửi lại đến khi GET hợp lệ. |
| GET hợp lệ trả `null`, `PENDING` hoặc `FAILED` trong khi có intent đang chờ | Hiển thị dữ liệu booking đã biết. Chỉ khách mới kích hoạt “Gửi lại cùng yêu cầu”, sau GET. `FAILED` từ GET chưa gắn với intent hiện tại. | Replay cùng key. Nếu request cũ chưa insert, nó có thể tạo đúng một attempt cho key đó. Nếu key đã có, backend trả attempt tương ứng. |
| POST trả `PENDING` | Hiện trạng thái đang xử lý. Trước khi replay tiếp phải GET ở lượt mới. | Giữ key. Response `200 PENDING` có thể là attempt đang active với key của tab khác. |
| POST trả `data.status: FAILED` | Khi response thuộc request hiện tại, hiện lý do và “Thử lại thanh toán”. | `201 FAILED` là attempt vừa tạo. Theo contract, `200 FAILED` chỉ có ở replay đúng key, kể cả recovery. Xóa bản ghi đã xác nhận, chỉ sinh key mới khi khách bấm thử lại. |
| GET hoặc POST xác nhận `SUCCEEDED` cho booking | Khóa thanh toán và cập nhật trạng thái từ backend, kể cả attempt do tab khác hoàn tất. | Đóng intent và xóa bản ghi của booking. |
| Lỗi HTTP `400`/`409` hoặc booking không đủ điều kiện | Hiện lỗi riêng, không dùng nó làm kết quả `FAILED`. Booking đã hủy khóa thao tác. Nếu lỗi key/validation bất thường thì khóa intent và điều tra theo contract. | Chỉ dọn khi booking đã được xác nhận hủy hoặc kết quả terminal đã rõ. Từ chối tự tạo key thay thế khi chưa biết kết quả intent hiện tại. |
| Logout, đổi user hoặc session token hết hạn | Xóa key khỏi bộ nhớ đang hiển thị, hủy hiệu lực callback cũ và dọn bản ghi đã đóng. Giữ bản ghi chưa rõ ở namespace user cũ, chỉ cho chính user đó đọc lại sau xác thực trong cùng tab. | Không dùng chung key giữa user. Không có TTL tự xóa bản ghi chưa rõ. Đóng/xóa storage của tab có thể mất key. |
| Tab khác, đóng tab hoặc mất storage, GET trả `PENDING` | Hiện trạng thái chỉ đọc và kiểm tra lại. Nếu quá hạn mà không còn key, dùng đường vận hành D-04 trong lab. | Không đoán lại key cũ. Sau khi GET thấy `FAILED` và không còn intent local, có thể tạo intent mới theo thao tác khách. |

GET latest không xác định quan hệ với key, ngay cả khi payment ID thay đổi. Cùng-key replay tận dụng unique key trên server và phân biệt `FAILED` của intent mà không cần thay đổi body, response, route hay CORS. HTTP `200` có payment active nhưng không replay chỉ có thể trả `PENDING`/`SUCCEEDED`. UI không cần đọc header `Idempotency-Replayed`; API test vẫn kiểm tra header này.

Khi GET đến muộn, chỉ nhận response cho phiên, booking và thao tác mới nhất. Khóa POST/reconcile trong tab. Tab độc lập có thể tạo key riêng, vì vậy backend bảo đảm tối đa một attempt active/success và không có giao dịch thành công trùng. Test tách double-click trong cùng tab với concurrent request dùng key khác.

## D-04 — Stale PENDING recovery

### Payment state transitions

| Trạng thái lưu | Tác nhân / điều kiện | Kết quả |
| --- | --- | --- |
| Chưa có attempt active | POST hợp lệ với key chưa dùng, booking payable | Transaction prepare insert `PENDING` với amount backend. Nếu lịch sử có `FAILED`, vẫn giữ hàng cũ. |
| `PENDING` | MOCK trả thành công trong timeout, booking chưa hủy, update còn trước deadline DB | Finalize đổi đúng hàng thành `SUCCEEDED`. |
| `PENDING` | Kịch bản decline, provider lỗi/timeout, hoặc booking đã hủy | Finalize đổi đúng hàng thành `FAILED` với lý do phù hợp nếu hàng còn `PENDING`. |
| `PENDING` chưa đến deadline | GET hoặc POST replay cùng key | GET đọc row. Replay trả `200 PENDING` và không tạo attempt. |
| `PENDING` đã đến deadline | POST cùng key đi qua kiểm tra quyền/booking, hoặc thao tác vận hành cô lập chọn đúng payment ID | Đổi hàng đó thành `FAILED` dưới khóa. POST trả `200` cùng ID và `Idempotency-Replayed: true`. |
| `PENDING` đã đến deadline | Provider trả thành công muộn hoặc finalize đợi khóa qua deadline | Điều kiện ghi `SUCCEEDED` thất bại. Nếu còn `PENDING`, finalize có thể ghi `FAILED` theo cùng quy tắc deadline. Nếu đã terminal, trả trạng thái hiện hữu. |
| `FAILED` | Cùng key | Replay kết quả terminal của cùng attempt. Một POST mới với key mới có thể tạo hàng `PENDING` riêng nếu booking payable. |
| `SUCCEEDED` | Cùng key, hoặc key mới chưa dùng trên cùng booking | Giữ `SUCCEEDED`. Cùng key replay. Key mới nhận payment active, không có insert. |

### Điều kiện và transaction

1. `prepare` giữ transaction hiện có. Khóa row booking trước, rồi đọc/khóa attempt khi cần. Ghi `created_at` bằng `clock_timestamp()` lúc insert và commit `PENDING` trước khi gọi MOCK. Mốc thời gian này loại thời gian đợi khóa khỏi tuổi attempt. GET và replay không gia hạn deadline.
2. Gọi provider ngoài transaction với timeout đề xuất **2 giây** tính từ lúc gọi. Dùng đồng hồ monotonic để loại kết quả đến sau giới hạn kể cả khi callback timer xử lý trễ. Khi timeout, finalize thất bại của provider. Provider MOCK thuần nội bộ và không có side effect tài chính. Completion đến muộn không được khởi động finalize thành công riêng.
3. Deadline tuyệt đối của attempt là `created_at + 30 giây`. Khi quyết định cạnh tranh ở DB, kiểm tra bằng `clock_timestamp()` sau khi lấy khóa và kiểm tra ngay trong điều kiện ghi thành công. `SUCCEEDED` yêu cầu attempt còn `PENDING`, provider `MOCK`, booking chưa hủy và thời điểm DB trước deadline. Recovery yêu cầu `PENDING`, provider `MOCK` và thời điểm DB đã đến deadline. Cả hai cập nhật đúng ID và dùng kết quả đã commit nếu không còn `PENDING`.
4. Cùng-key POST phục hồi theo thứ tự kiểm tra hiện có rồi replay. Request key khác khi vẫn có attempt active giữ hành vi trả `200 PENDING` không gắn key, kể cả khi active đã quá hạn. Điều này tránh dùng một key mới để vừa phục hồi hàng cũ vừa tạo attempt. GET giữ tính chỉ đọc và không sửa payment. Khi mất key hoặc booking đã hủy trước recovery, operator của Booking có thể gọi cùng thủ tục có khóa trên đúng payment ID, chỉ trong DB test đã định danh, với lý do và audit. Không cần endpoint mới, scheduler hay worker chạy liên tục.
5. Finalize, recovery và cancel theo cùng thứ tự khóa booking → payment khi cần. Nếu finalize thành công trước deadline, recovery thấy `SUCCEEDED` và giữ nguyên. Nếu recovery thắng, finalize đến muộn giữ `FAILED`. Thời điểm quá hạn được kiểm tra tại phép cập nhật và áp dụng cho mọi process cùng DB, kể cả khi tiến trình provider cũ vẫn còn trả callback. Cùng-key replay sau recovery vẫn trả hàng cũ và chỉ key mới, được tạo sau xác nhận thất bại, mới có thể mở attempt mới.

Chỉ bật/chạy recovery sau khi các process cùng DB dùng cùng quy tắc finalize. Biến thể dùng `created_at`, `status` và các index/constraint hiện có, nên chưa cần migration. Nếu sau này cần deadline hoặc phiên bản policy riêng theo từng hàng hoặc provider có side effect, quyết định thiết kế mới và migration SQL versioned thuộc Booking Service.

## D-05 — Spec Kit và môi trường kiểm chứng

1. BE giữ `specs/001-h02-payment-mock/` và constitution. Khi nhóm duyệt bản spec qua PR, FE chỉ liên kết đến đường dẫn tại SHA của BE đã duyệt. Dùng Specify CLI 1.4.4 với Codex và PowerShell. Xác nhận `.specify/` và skills theo quy trình repo trước khi chia sẻ config. Duy trì trạng thái Gate và quyết định trong spec nguồn.
2. Hiền chạy `npm ci`, BE unit/HTTP tests và FE Vitest/build trực tiếp trên Windows. Với DB test đã cấp, launcher `npm run dev:local` đọc `.env.local`, chạy Identity `3001`, Booking `3002`, Notification `3003` và chỉ chạy server. Vite real mode trỏ vào ba origin local và nhận `FRONTEND_ORIGIN` khớp. Tắt Cloudinary cho bài H02. [Quickstart](quickstart.md)
3. Nhóm cấp hai đích PostgreSQL 17 cô lập, ưu tiên Neon test branch xuất phát từ nguồn test rỗng hoặc dữ liệu tổng hợp. Hai database test riêng cũng phù hợp. Cấp endpoint direct, database và roles đúng schema cho từng service, với TLS theo cấu hình Neon. Cam kết quyền migration, seed, transaction/concurrency và recovery tại đích cụ thể trước khi có thao tác ghi. [Neon branching](https://neon.com/docs/introduction/branching) · [Neon direct connections](https://neon.com/docs/connect/choose-connection#pooled-vs-direct-connections)
4. **DB sạch.** Xác nhận đích rỗng và quyền `btree_gist`, chạy từng migration runner theo thứ tự, một process cho mỗi schema. Kiểm tra 001–005 của Booking, ledger, readiness và seed fixture được phép.
5. **DB nâng cấp.** Trên đích test khác, dùng `e49f53a` chạy 001–003 rồi tạo user, booking và payment test. Sau khi dừng process cũ, dùng candidate `c2a1e93` trên đúng đích này, áp dụng 004–005, so sánh ID, amount, status, count và kiểm tra rerun. Migration 002 xóa dữ liệu mô hình phòng họp cũ, nên đường upgrade kiểm tra mô hình khách sạn đã ở 003.
6. Hiền/Nam dùng PostgreSQL thật kiểm tra transaction, concurrent requests, restart và recovery, rồi browser real mode kiểm tra MOCK, retry và reload trên cùng đích đã cấp. Dùng fixture UUID riêng và báo cáo theo SHA, migration ledger, request ID, số hàng và kết quả đã che token/key.
7. Thạch kiểm Dockerfile/CI, xác minh Render staging và Cloudflare Pages preview khi được cấp quyền, dùng Compose nếu cần. Thạch ghi SHA, image/build, DB target test, `/health`/`/ready`, Pages `dist` và origin. Hiền phối hợp smoke test. Production và DB dùng chung chưa được cấp quyền nằm ngoài thao tác ghi của cả ba luồng.
