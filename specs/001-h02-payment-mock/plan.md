# Kế hoạch triển khai — H02 Payment MOCK

**Trạng thái** `DRAFT` · **Ngày** 06/12/2026 · **Gate 2** `NOT READY` · **Nhánh dự kiến** `feat/h02-payment-mock-demo` tại từng repo được duyệt

**Đầu vào** [Đặc tả 9 FR, 18 AC](spec.md), [constitution dự thảo](../../.specify/memory/constitution.md), [quyết định Gate 1](gate-1-decisions.md) và [baseline audit](baseline-audit.md).

## Tóm tắt

Hoàn thiện thanh toán MOCK theo fixture trong lab và tải lại đúng trạng thái khi phản hồi bị gián đoạn. Booking Service sở hữu outcome, amount, transaction và recovery. Frontend quản lý intent theo tab, đối chiếu GET và chỉ replay theo thao tác khách. Hai API, mô hình PostgreSQL và các bộ phận UI hiện tại được giữ tương thích. Toàn bộ phạm vi triển khai dưới đây chờ D-01–D-05 và Technical Reviewer duyệt.

## Technical context

| Mục | Dự thảo |
| --- | --- |
| Baseline | BE `c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882`, FE `e2bcef09fb94e73d77b3ff556c238b67f9de8b8a`. Cả hai `PROPOSED`. Kế thừa bằng chứng 121/121 test BE, 124/124 test FE và FE build ở đúng SHA. |
| Language/runtime | Hiền chạy Node.js/npm trực tiếp trên Windows. BE giữ Node 24 theo image/CI, Express và `pg`. FE dùng React/Vite, Vitest, pin Node `22.16.0` cho Pages và đã kiểm thử trên Node 24. Browser kết nối services local qua loopback. PostgreSQL 17 test được cấp từ xa. |
| Storage | `booking.bookings`, `booking.payments` theo 002–003, `sessionStorage` cho key chưa rõ. Baseline Booking còn có migration 004–005 của media/review. |
| Ràng buộc thời gian | Provider MOCK hoàn thành trong 2 giây đo monotonic để nhận kết quả. Deadline DB để ghi `SUCCEEDED` là 30 giây theo `created_at`, kiểm tra tại update sau khi khóa. Cùng đơn vị và ranh giới trong tests và code. |
| Scope và kiểm thử | H02 theo FR-001–FR-009, AC-01–AC-18. Unit/HTTP contract, PostgreSQL thật cho concurrency/migrations, browser real mode cho E2E và regression của hai repo. |
| Điều kiện chưa xác nhận | D-01–D-05 và Technical Reviewer chặn mở implementation. Đích PostgreSQL test, quyền ghi và quyền operator chặn các bước tích hợp cần DB. Docker build và cloud preview thuộc luồng xác minh của Thạch. Runtime và migration hiện `UNVERIFIED`. |

## Constitution Check trước và sau thiết kế

| Nguyên tắc | Đối chiếu dự thảo |
| --- | --- |
| I–II. Spec trước code, tương thích API | Dừng Gate 2 khi chưa có approval. Boundary dùng hai endpoint `/api/v1`, JWT, strict body, error envelope và `X-Request-Id` hiện có. |
| III–IV. Ownership và migration | Booking là nơi duy nhất ghi payment. Dùng row lock, conditional update và unique constraint sẵn có. Hai trục kiểm thử 001–005 và nâng cấp 001–003 → 004–005. Không thêm migration theo thiết kế hiện tại. |
| V–VII. Test, quyền và E2E | Test theo FR/AC, fail closed với cấu hình demo sai, lab/operator được cấp quyền, FE tách user theo auth thật. Nghiệm thu browser → HTTP → PostgreSQL thật. |
| VIII–IX. Scope và Git | Tận dụng dependencies, CSS và ba service. Giữ media, review, Identity, Notification, H12 và Phase 2 ngoài phạm vi sửa đổi. Nhánh và PR riêng sau approval. |
| X. Bằng chứng | Kết quả baseline được ghi đúng SHA. Các test kế hoạch mang `PLANNED`. Không phát sinh ngoại lệ constitution cho thiết kế. |

## Kiến trúc và thứ tự thực hiện

### A. Demo provider

- Nam thống nhất parser config ở `src/config/env.js` và đăng ký provider tại `src/app.js` của Booking Service. Map UUID booking → outcome đứng sau opt-in server. Cấu hình lỗi ngoài lab, UUID/mode sai hoặc target DB không thuộc lab phải bị từ chối trước startup/recovery. Lab dùng endpoint và roles PostgreSQL riêng, nhận diện theo đích test được cấp. Booking ngoài map và config tắt dùng `SUCCESS`. Giữ provider và schema public hiện tại.
- Trong prepare, khóa booking rồi tra key và active payment. Chỉ khi thực sự insert, tra có attempt đã commit của booking chưa, bằng cùng transaction. Tính đây là lượt đầu nếu chưa có hàng, chuyển kết quả nội bộ cho MOCK sau commit. Rollback không tiêu thụ lượt. Cùng cấu hình lab qua restart, callback/no callback vẫn tính theo lịch sử đã commit. Reset bằng UUID fixture mới.

### B. Stale `PENDING` recovery

- Prepare khóa booking, rồi payment khi cần. Insert `PENDING` với amount từ booking và `created_at` dùng đồng hồ DB lúc insert, commit trước charge. Gọi provider ngoài transaction, timeout 2 giây và bỏ completion đến muộn bằng monotonic elapsed time. Không giữ lock trong lúc chờ.
- Finalize, same-key recovery và thao tác operator áp dụng cùng thứ tự khóa. Dùng clock tại phép update cho `PENDING` và deadline, recovery bắt đầu khi tuổi đạt 30 giây, ghi thành công chỉ trước mốc đó. Outcome MOCK đến muộn hoặc terminal đã tồn tại không thể ghi đè. Cancel khóa cùng booking. Thuộc tính amount và key không thay đổi trong finalize/recovery.
- POST owner cùng key hợp lệ kiểm tra recovery trong transaction tra replay. Nhánh bắt unique conflict dùng cùng xử lý replay. Nếu stale, cập nhật rồi trả `200` cùng ID và header replay. Key khác tiếp tục trả active attempt chưa nhận key đó, GET chỉ đọc. Booking cancelled vẫn đi theo validation hiện có. Nếu mất key hoặc booking đã hủy, Booking operator trên lab gọi lệnh nội bộ nhắm payment ID, có quyền và log tối thiểu. Lệnh dùng domain path chung, không charge, không có batch/endpoint. Quy trình triển khai lab dừng toàn bộ process phiên bản cũ trước khi bật policy.

### C. Frontend lifecycle

- Owner FE thêm mô-đun riêng cho intent theo backend target và mode, user đã xác thực, booking UUID. Ghi key đồng bộ trước POST. Nếu storage lỗi, không phát POST mới. Reload cùng tab khôi phục sau auth rồi GET. Logout/đổi user hủy callbacks và dọn state đang hiển thị, giữ key chưa rõ trong namespace đúng user, không có TTL xóa key.
- Phân biệt GET latest theo booking với POST outcome theo intent. Timeout/network/5xx và POST `INVALID_RESPONSE` có thể xảy ra sau commit nên giữ key, hiển thị chưa xác nhận và không auto-retry. Payment adapter giữ envelope để phân biệt `{data:null}` hợp lệ với JSON thiếu `data` hoặc status lạ. Chỉ GET hợp lệ của lượt hiện tại mới mở replay một lần theo thao tác khách. GET `FAILED` cũ không làm mất key. `FAILED` từ POST tương ứng cho retry bằng key mới. `SUCCEEDED` khóa thanh toán. Nếu không còn key và GET `PENDING`, FE chỉ đọc và lab operator xử lý.
- `PaymentPanel` khóa click đồng bộ và dùng generation theo auth/booking để bỏ kết quả đến muộn. `BookingResultPage` tránh để dữ liệu cũ cập nhật booking hiện hành. Kiểm tra 401 của request cũ vì client hiện clear session toàn cục. Chặn 401 từ phiên đã thay thế tại HTTP client bằng đối chiếu phiên request, kèm regression. Tái sử dụng `PaymentStatusBadge`, adapter, CSS và điều hướng hiện có. Nút “Thử lại thanh toán” xuất hiện cho `FAILED` đã xác nhận.

### D. Môi trường và xác minh runtime

| Luồng | Người phụ trách | Thiết lập và bằng chứng |
| --- | --- | --- |
| Local development | Hiền | Windows + Node.js/npm. Viết code sau khi Gate 2 được duyệt và chạy BE unit/HTTP với fake, FE Vitest và build mà không cần Docker hay DB. Với DB test được cấp, chạy `npm run dev:local` cho BE và Vite real mode trỏ vào services local. |
| PostgreSQL integration | Hiền thực hiện cùng Nam và owner FE. Owner DB cấp quyền | Dùng hai đích PostgreSQL 17 cô lập, ưu tiên Neon test branch hoặc hai database test riêng được cấp. Dùng kết nối direct và TLS với Neon. Đích sạch áp dụng 001–005, đích nâng cấp giữ fixture `e49f53a` sau 001–003, dừng process cũ, áp dụng 004–005 và đối chiếu. Ghi roles/schema, `btree_gist`, readiness, ledger/rerun, transaction, concurrency và browser E2E. |
| Docker build và cloud deployment | Thạch phụ trách, Hiền phối hợp smoke test | Kiểm build từng Dockerfile trên CI hoặc máy Thạch. Khi staging được phép, xác nhận ba Render service đúng SHA và DB test, `/health`/`/ready`, cùng Cloudflare Pages preview build `dist`, route SPA và CORS/WebSocket origin. Compose là lựa chọn kiểm thử của Thạch. |

- Cấp quyền và xác minh đúng endpoint, database và roles trước migration, seed, recovery hoặc HTTP ghi. Production Render/Neon và database dùng chung chưa được cấp quyền nằm ngoài mọi thao tác ghi. Các bước thiết lập và lệnh Node ở [quickstart](quickstart.md).
- Kịch bản fault injection chỉ nằm trong test harness cục bộ, qua injected MOCK/repository test hook hoặc proxy test ngoài production. Bắt buộc có chốt sau DB commit trước khi thả response/kết thúc tiến trình và kiểm tra đúng precondition bằng đọc DB. Không thêm API/debug route vào sản phẩm.
- Regression BE/FE dùng scripts hiện có. Browser real mode chạy `FAILED → Thử lại thanh toán → SUCCEEDED` với một booking và hai key. Đối chiếu request ID, kết quả HTTP và hàng thật, không dùng mock adapter làm bằng chứng E2E. Xem [quickstart](quickstart.md), [test matrix](test-matrix.md) và [tasks](tasks.md).

## Cấu trúc và ownership

| Repo | Source/test thực thi sau review | Tài liệu |
| --- | --- | --- |
| `cloud-room-booking` | `services/booking-service/src/{config,services,repositories}`, `src/app.js` trong service, `services/booking-service/{scripts,tests}`. Local dùng `scripts/start-local-backend.mjs`. Thạch dùng Dockerfile và có thể dùng Compose baseline để xác minh deployment. | H02 tại `specs/001-h02-payment-mock/`. [Mô hình dữ liệu](data-model.md) · [Contract tích hợp](contracts/payment-http.md) |
| `MiroCloudFE` | `src/components/payments/`, các adapter `src/api/http/`, auth/router hiện có. Test renderer và HTTP adapter đặt cạnh module theo convention FE. | `docs/backend-integration.md` trỏ đúng SHA spec sau khi bản đó được duyệt. |

## Điều kiện mở triển khai

Khánh và các owner phê duyệt D-01–D-05 với tham chiếu. Technical Reviewer duyệt [checklist](checklists/implementation.md), [traceability](traceability-matrix.md) và [Gate 2 review](gate-2-review.md), đồng thời chốt các phát hiện CRITICAL/HIGH theo bước bị ảnh hưởng. Sau đó mới chuẩn bị nhánh riêng theo T001. Viết code và unit test tại máy Hiền không phụ thuộc Docker hoặc việc bàn giao credential DB. Chỉ các bước cần PostgreSQL/E2E chờ đích và quyền test, còn Docker build và xác minh deployment được Thạch thực hiện trên môi trường được phép.
