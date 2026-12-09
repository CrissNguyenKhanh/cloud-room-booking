# Phase 1 · Gate 3 Integration Review

Ngày 06/12/2026. Review theo constitution, Spec Kit 1.4.4 và Hybrid SDD. Gate 1 và Gate 2 giữ quyết định nội bộ đã ghi. [H02 final review](../001-h02-payment-mock/final-review.md) · [H12 final review](../002-h12-service-catalog/final-review.md)

## Cây mã và xung đột

| Checkout | Branch và HEAD | Trạng thái |
| --- | --- | --- |
| H02 BE / FE | `codex/h02-payment-mock-demo` · `c2a1e93` / `e2bcef0` | Thay đổi chưa commit được giữ nguyên; hash từng tệp khớp bản trước tích hợp. |
| H12 BE / FE | `codex/h12-service-catalog` · `c2a1e93` / `e2bcef0` | Thay đổi chưa commit được giữ nguyên; hash từng tệp khớp bản trước tích hợp. |
| Tích hợp BE / FE | `codex/phase1-gate3` · `c2a1e93` / `e2bcef0` | Cả hai feature và các remediation nằm trong working tree chưa commit. |
| Tương thích BE Platform | `codex/phase1-gate3-rbac` · `ad547e6` | Cây Commerce cùng route permission hiện có của Platform, chưa commit. |
| Checkout gốc BE / FE | `feat/booking-payment-api` / `feat/admin-notification-ui` | Source không thay đổi. Hồ sơ đặc tả và review tiếp tục nằm ở checkout tài liệu BE. |

`app.js` kết hợp config provider H02 và dependency injection cho H12. HTTP client dùng trạng thái session tại thời điểm gửi cho request xác thực và bỏ bearer trên request catalog. Tài liệu tích hợp FE kết hợp được tự động. Route/App/navigation, các adapter, module SQL, CSS và fixture còn lại ghép theo file. Trên Platform, ghép phần env mẫu của Platform với phần Commerce và chỉ bổ sung permission wiring ở hai route payment.

## Bộ kiểm thử thực tế

Windows, Node.js `v24.14.1`, npm `11.11.0`. Các kết quả dưới đây đến từ chạy trực tiếp trên cây đã kết hợp.

| Lần kiểm | Kết quả |
| --- | --- |
| BE `npm run check` và `node --check` trên file JS thay đổi | Đạt |
| BE `npm test` tích hợp | **133 đạt**, 2 PostgreSQL opt-in bỏ qua, 0 fail. Identity 9, Booking 74, Notification 50. |
| FE `npm run test:run -- --maxWorkers=4` | **159/159 đạt**, 32 file test. |
| FE `npm run build` | Đạt production build, real mode với origin loopback. |
| Edge Headless `/services` | HTTP giả lập ở loopback. Navigation công khai, lỗi/retry bằng Tab và Space, focus nhìn thấy, hai nhãn trạng thái và placeholder, không tràn ở 360/1280 px. Hai GET, không gửi Authorization. |
| BE `ad547e6` overlay `npm run check` và `npm test` | **159 đạt**, 2 PostgreSQL opt-in bỏ qua, 0 fail. Identity 24, Booking 82, Notification 53. |
| Diff và credential | `git diff --check` đạt; kiểm thêm whitespace tệp mới và mẫu private key, token, JWT, credential trong DSN. Chỉ có giá trị tổng hợp trong fixture đã biết. |
| Lint | Không có script hoặc cấu hình lint dành cho hai ứng dụng trên các snapshot đã kiểm. |

### Kiểm tra timeout

Admin Bookings lọc UUID và WebSocket Notification phát sự kiện BOOKING_CREATED đều giữ nguyên source/test liên quan. Mỗi bài qua **3/3 lượt trên baseline sạch và 3/3 lượt trên cây tích hợp** khi chạy riêng; FE dùng một worker cho lần đối chiếu. Timeout cũ xuất hiện khi có suite cạnh tranh tài nguyên. Admin test mô phỏng chuỗi gõ UUID theo từng phím. WebSocket chờ tin với ngưỡng 500 ms. Chạy lại không tái hiện timeout hay cho thấy dấu hiệu lỗi isolation. Điều kiện tải/phân luồng là giả thuyết phù hợp, chưa chứng minh nguyên nhân duy nhất. Giữ nguyên timeout.

### Platform/RBAC

Ref đã fetch `origin/feat/platform-rbac-admin` là `ad547e6`, hậu duệ trực tiếp của baseline theo merge base `c2a1e93`. Overlay giữ JWT issuer/audience/subject và normalization `USER → CUSTOMER`. POST payment sử dụng `payments.create`. GET own chấp nhận role có `payments.create` hoặc `payments.read` rồi áp ownership. Test kiểm CUSTOMER, USER, staff bị chặn theo policy, non-owner, JWT sai, error/request ID và catalog guest độc lập với quyền payment. Không sửa bảng role hoặc middleware dùng chung.

### Migration

Quét 27 refs đã có, gồm baseline và Platform; phiên bản Booking đã commit là 001–005. H02 giữ schema. H12 chỉ thêm bảng của Booking, không FK liên schema hay thay migration lịch sử. Price int32 và stable ordering đã đối chiếu mã. Fixture test upsert vùng UUID tổng hợp, theo một transaction và có guard đích. `006` giữ `TEMPORARY_MIGRATION_VERSION`; tên và ledger chính thức chờ phối hợp với Nam/Thạch. Không có PostgreSQL test được cấp để thử clean/upgrade và rerun thật.

## Đề xuất cấu trúc commit và PR

- **BE** Commit H02 payment/recovery và test. Commit H12 catalog, migration đã thống nhất và fixture/test. Commit hồ sơ kiểm chứng theo SHA backend khi đưa tài liệu vào PR.
- **FE** Commit H02 intent/reconciliation và test. Commit H12 catalog/navigation và test; giữ hai hành vi của HTTP client. Liên kết PR BE và FE qua cùng bản đặc tả.
- **Platform** Đưa permission wiring và test vào commit tích hợp riêng trên snapshot Platform được chọn. Nội dung PR ghi rõ quyết định đã được Hiền duyệt, trạng thái migration, bằng chứng DB/browser và người phụ trách Docker/cloud.

## Kết luận Gate 3

**Local verification** `PASS` cho suite, syntax, production build và UI smoke H12 qua HTTP giả lập. Các finding đã nêu có xử lý trong phạm vi Commerce. **Runtime acceptance** `BLOCKED_ENVIRONMENT` cho PostgreSQL và browser real mode. **Release readiness** Chờ bằng chứng runtime và xác minh Docker/cloud phối hợp với Thạch. [Runbook](runtime-verification-runbook.md)

## Source-control checkpoint

Technical Reviewer đã chấp nhận LOCAL VERIFICATION PASS cho cây Gate 3 hiện tại. Cả hai worktree checkpoint giữ mã nguồn đã kiểm thử, kể cả remediation. Source, dependency và cấu hình runtime khớp theo từng tệp sau chuẩn hóa CRLF/LF của Git. Bằng chứng suite và build Gate 3 áp dụng cho các tree mã nguồn dưới đây.

- BE source tree trước commit tài liệu `464ed16d742d2e0d02f5cbb01d1df3e9f5932124`.
- FE source tree `4c65c64d7b17c564f8dcbb43a98894775d8a6ce9`.

`APPROVED_BY_HIEN` chỉ áp dụng phạm vi phát triển nội bộ. Overlay Platform/RBAC được giữ làm bằng chứng riêng. PostgreSQL và browser real mode vẫn `BLOCKED_ENVIRONMENT`. Migration `006` là `TEMPORARY_MIGRATION_VERSION`; kiểm lại refs, ledger và phối hợp số với các owner trước khi merge. Release chưa sẵn sàng.
