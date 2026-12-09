# Test matrix — H02 Payment MOCK

**Trạng thái** Đã chạy kiểm thử cục bộ · **PostgreSQL và browser real mode** `BLOCKED_ENVIRONMENT`

**Lớp bằng chứng** `FE` là Vitest/renderer hoặc adapter test, `BE` là kiểm thử Node/HTTP của service, `PG` là PostgreSQL 17 thật trên Neon test branch hoặc DB test riêng được cấp, `Browser` là FE real mode → HTTP → PG. Hiền có thể chạy `FE`/`BE` unit hoặc fake bằng Node/npm trên Windows. Với các case trước/sau commit và cạnh tranh, dùng chốt điều khiển trong harness cô lập và đối chiếu số hàng DB. Mỗi test ghi version, đích test đã duyệt, đầu vào đã che key/token, thời điểm/mốc DB nếu liên quan và kết quả thực tế khi chạy.

## Bằng chứng kiểm thử

Các case cần runtime sau đây giữ trạng thái `BLOCKED_ENVIRONMENT` do chưa có đích PostgreSQL test được cấp và browser real mode kết nối vào đích đó. TC-02–TC-04, TC-06–TC-08, TC-12–TC-13, TC-16–TC-22, TC-24–TC-30, TC-32–TC-33. Nếu một case có cả fake/component test, kết quả cục bộ chỉ là bằng chứng cho phần đã chạy. Các tiêu chí theo từng case giữ nguyên.

Booking `tests/payment.test.js`, `tests/payment-provider.test.js`; FE `PaymentPanel.test.jsx`, `paymentIntentStorage.test.js`, `payments.test.js`, `client.test.js`. Kết quả chạy suite được ghi tại [Gate 2 review](gate-2-review.md).

H02 đã kiểm lại provider theo đúng fixture, phản hồi payment đúng booking, key tồn tại qua lỗi và bảo toàn session trên cây kết hợp. Baseline Platform có thêm coverage cho JWT CUSTOMER/USER, permission và ownership. Các suite cục bộ, build và test opt-in bỏ qua ghi ở [Phase 1 integration review](../phase1/integration-review.md). [Final review](final-review.md)

| Case | Lớp | AC | Điều kiện và thao tác | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| TC-01 | FE | AC-01, AC-12 | Render panel của booking và trì hoãn GET. Sau đó GET trả amount từ payment. | Nhãn MOCK/không thu tiền thật, loading rõ, amount theo booking/backend, không có dữ liệu thẻ. |
| TC-02 | BE, PG | AC-02, AC-12 | Fixture `SUCCESS`, POST hợp lệ rồi GET và đọc DB. | `201 SUCCEEDED`, cùng ID, amount khớp, một hàng và có thời điểm paid. |
| TC-03 | BE, FE, PG | AC-03 | Fixture `FAILURE`, POST rồi render HTTP 201. | Attempt `FAILED` với lý do ổn định, UI báo lỗi nghiệp vụ, retry hiện rõ. |
| TC-04 | BE, FE, PG | AC-04, AC-06, AC-13 | `FAIL_ONCE`, lần đầu fail, replay key cũ, sau đó bấm thử lại. | Replay vẫn trả cũ, retry có key/ID mới, tổng một `FAILED` và một `SUCCEEDED`. |
| TC-05 | FE | AC-05 | Double-click đồng bộ khi POST đầu đang chờ. | Một key, một POST, trạng thái đang gửi khóa nút. |
| TC-06 | BE, PG | AC-05, AC-06 | Hai kết nối gửi cùng key, giữ provider pending tại chốt. | Một insert/charge, request còn lại replay cùng ID, `200` và header replay. |
| TC-07 | BE, PG | AC-05, AC-11 | Hai key khác cùng booking, request đầu còn pending. | Tối đa một attempt active, request còn lại trả active ID, key mới không được gắn. |
| TC-08 | BE, PG | AC-06, AC-11 | Replay key cũ sau terminal, thử với `FAILED` và `SUCCEEDED` trên hai fixture. | `200`, cùng ID/status, replay header, không insert. |
| TC-09 | FE | AC-07, AC-11 | Reload từ `PENDING`, `FAILED` đã xác nhận và `SUCCEEDED`, thử ở trang kết quả và My Bookings. | GET phục hồi trạng thái, `PENDING` cho kiểm tra, `FAILED` cho retry khi đủ điều kiện, `SUCCEEDED` khóa thao tác. |
| TC-10 | FE, BE | AC-08 | POST timeout/network, GET thành công `{data:null}`, khách bấm replay. | Không có POST tự động. Cùng key sau GET hợp lệ. |
| TC-11 | FE | AC-08, AC-16 | POST không rõ, GET trả lỗi, JSON thiếu `data` hoặc status lạ. | Giữ key và khóa replay đến GET hợp lệ. `null` hợp lệ khác response hỏng. |
| TC-12 | Browser, PG | AC-08, AC-11, AC-16 | Chuyển POST đến BE, chứng minh `SUCCEEDED` đã commit rồi trả 5xx từ transport lab. | FE giữ intent chưa rõ, GET khẳng định paid, không tạo thêm POST/hàng. |
| TC-13 | Browser, PG | AC-08, AC-15, AC-16 | Sau commit `FAILED`, bỏ response hoặc thay bằng 5xx/2xx JSON không dùng được. | GET/latest không xóa key. Khách replay cùng key và nhận `200 FAILED` cùng ID, sau đó mới được tạo intent mới. |
| TC-14 | FE, BE | AC-07, AC-15 | Attempt mới không rõ, GET thấy `FAILED` cũ. Reload và xác thực lại cùng user trong cùng tab. | Khôi phục key mới đang chờ, giữ qua GET cũ, dùng cùng key khi replay. |
| TC-15 | FE | AC-15, AC-16 | Chặn ghi `sessionStorage` trước POST. Dùng scoped record hiện có cho các user/booking/backend khác nhau. | Không phát POST nếu không lưu được. Không trộn key giữa namespace, không xóa key chưa rõ theo thời gian. |
| TC-16 | FE, BE, PG | AC-07, AC-17 | Xóa storage trong tab khi `PENDING`; thử lệnh lab với UUID sai/ngoài fixture, DB sai, row chưa stale, terminal, rồi đúng row stale. | UI chỉ đọc, không sinh key để recovery. Chỉ lần đúng đích và đúng điều kiện đổi một row, audit tối thiểu. |
| TC-17 | BE, PG | AC-09 | GET/POST bằng JWT thiếu, hết hạn hoặc user khác. | `401` hoặc `404 BOOKING_NOT_FOUND` đúng trường hợp, không rò payment hay tạo hàng. |
| TC-18 | BE, FE, PG | AC-10 | POST cho booking đã hủy với key mới và key đã dùng, đọc GET với owner. | POST `409 BOOKING_NOT_PAYABLE` trước replay, không insert. GET đọc được lịch sử, UI khóa trả tiền. |
| TC-19 | BE, PG | AC-14, AC-18 | Cancel thắng sau prepare trước finalize. Bài đảo thứ tự khi finalize thắng. | Cancel thắng thì attempt `FAILED`. Nếu paid thắng, cancel `409 PAID_BOOKING_CANNOT_CANCEL`. |
| TC-20 | BE, PG | AC-11 | Gửi key mới chưa dùng vào booking đã paid. | `200` với payment cũ, không header replay, không gắn key mới và không insert. |
| TC-21 | BE, PG | AC-12 | Body thêm `amount`/`currency`/`scenario`, provider sai, key/UUID sai, hoặc booking có total 0. | `400` cho validation, `409` cho total 0, amount/currency server không thay đổi. |
| TC-22 | BE, PG | AC-13, AC-18 | Hai booking được cấu hình khác nhau và một booking ngoài danh sách. Làm rollback trước commit, replay sau commit, restart và reset bằng fixture mới. | Chỉ đúng fixture bị đổi outcome. Rollback/replay không tiêu hao lượt. Sau restart đọc lịch sử đã commit. Fixture mới chạy lại từ lượt đầu. |
| TC-23 | BE | AC-13 | Config lỗi ở production, lab opt-in mà DB không đúng, UUID/mode sai; thử default với demo tắt. | Validator từ chối cấu hình lỗi trước khi chạy. Default là `SUCCESS`. |
| TC-24 | BE, PG | AC-14 | Dùng key của booking khác cùng user, và thử hủy booking đã paid với khách/admin. | `409 IDEMPOTENCY_KEY_REUSED` và `409 PAID_BOOKING_CANNOT_CANCEL` tương ứng. |
| TC-25 | BE, PG | AC-18 | Ép MOCK vượt 2 giây, thử callback timer trễ và kết quả provider đến sau giới hạn. | Outcome muộn bị loại, finalize ghi `FAILED` một lần. Cùng-key replay trả kết quả đã lưu. |
| TC-26 | BE, PG | AC-06, AC-17 | Sau insert `PENDING` đã commit, dừng process test. Restart, GET và replay cùng key trước/từ mốc 30 giây. | GET luôn chỉ đọc. Trước mốc giữ `PENDING`, sau mốc replay cùng ID sang `FAILED`, không insert cho key cũ, sau đó key mới mới tạo attempt. |
| TC-27 | BE, PG | AC-05, AC-18 | Finalize/recovery chạy qua kết nối riêng, kiểm tra cả thứ tự thắng, và transaction đang chờ lock qua deadline. | Dùng clock DB sau khóa, trước 30 giây có thể success, từ 30 giây không success. Terminal không đổi. |
| TC-28 | BE, PG | AC-17, AC-18 | Thả completion của MOCK cũ sau recovery và sau khi retry mới đã thành công. | Attempt cũ vẫn `FAILED`, attempt mới vẫn là hàng `SUCCEEDED` duy nhất. |
| TC-29 | PG | AC-02, AC-12 | Đích PostgreSQL test rỗng đã xác nhận, role từng service, extension và toàn bộ migration hiện hành qua runner Node. Kiểm readiness rồi rerun. | Ledger đúng Identity 001, Booking 001–005, Notification 001–002. Rerun skip. Smoke amount/status trên fixture test. |
| TC-30 | PG | AC-02, AC-06, AC-12 | Trên đích test upgrade riêng, chạy snapshot `e49f53a` với 001–003, seed fixture khách sạn có payment, dừng process cũ, nâng cấp cùng đích DB lên candidate. | Chỉ 004–005 mới được áp dụng. ID, trạng thái, amount và replay key của fixture bảo toàn. Rerun skip. |
| TC-31 | FE | AC-05, AC-07, AC-15, AC-16 | Đổi booking/user, thả GET/POST/401 cũ sau khi phiên mới sẵn sàng, thử hai tab có key cùng hoặc khác. | Không logout nhầm phiên mới, không cập nhật UI khác scope. Key được giữ đúng scope. Giữa các tab backend vẫn quyết định duplicate. |
| TC-32 | Browser, PG | AC-01, AC-02, AC-03, AC-04, AC-07, AC-12 | FE real mode, một booking `FAIL_ONCE`, đi từ kết quả booking qua retry, reload và My Bookings. | MOCK và amount đúng, `FAILED → SUCCEEDED`, hai key và hai attempt theo DB, không có thanh toán thành công lặp. |
| TC-33 | BE, PG | AC-06, AC-17, AC-18 | Booking stale `PENDING`, GET và POST key khác, sau đó POST bằng key gốc. | GET và key khác không ghi, key khác không nhận replay header. Key gốc phục hồi đúng hàng. |
| TC-34 | BE, FE | AC-02, AC-06, AC-09, AC-10, AC-12, AC-16 | Contract snapshots và regression toàn repo, kiểm tra cả happy/error qua adapter và HTTP. | Hai route, status/body, strict provider, visibility, error envelope và request ID giữ tương thích. Các suite và FE build đạt khi chạy. |

**Khi thu bằng chứng** Hiền/Nam ghi rõ test chạy theo lớp nào. Mọi case `PG`/`Browser` vẫn cần PostgreSQL thật và browser qua backend HTTP thật khi được chỉ định. Báo cáo Docker build, Render staging và Pages preview do Thạch ghi riêng, không thay thế bằng chứng AC. [Quickstart](quickstart.md) · [Traceability](traceability-matrix.md)
