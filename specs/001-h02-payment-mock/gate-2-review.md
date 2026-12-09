# Gate 2 review — H02 Payment MOCK

**Trạng thái hiệu lực** `APPROVED_BY_HIEN` cho triển khai độc lập · **Nghiệm thu runtime** `BLOCKED_ENVIRONMENT`

Hiền phê duyệt trực tiếp D-01–D-05 theo chỉ thị DEVELOPMENT AUTHORIZATION trong chat ngày 06/12/2026, với BE `c2a1e93` và FE `e2bcef0`. Phạm vi là nhánh phát triển độc lập, unit/HTTP tests và build. Quyết định này không đại diện cho Khánh hoặc owner khác. Tài nguyên chung, số migration chính thức, PostgreSQL/E2E và tích hợp phát hành vẫn cần xác nhận tương ứng. Các ghi nhận review cũ bên dưới là lịch sử.

## Bằng chứng triển khai cục bộ ngày 06/12/2026

Windows, Node.js `v24.14.1`, npm `11.11.0`. Baseline BE `c2a1e93`, FE `e2bcef0`. Các thay đổi nằm trong worktree riêng, chưa có commit tính năng.

| Kiểm tra | Kết quả |
| --- | --- |
| BE `npm run check` | Đạt |
| BE `npm test` | 126 đạt, 1 harness PostgreSQL bỏ qua. Identity 9, Booking 67, Notification 50. |
| FE `npm run test:run -- --maxWorkers=4` | 129/129 đạt |
| FE `npm run build` | Đạt với cấu hình real mode và origin loopback. |
| PostgreSQL migration, fixture và browser real mode | `BLOCKED_ENVIRONMENT`. Đợi đích test riêng và quyền tương ứng. |
| Docker và cloud | Chưa chạy. Phối hợp với Thạch khi đến bước nghiệm thu phù hợp. |

H02 giữ chain Booking 001–005 hiện có. Harness PostgreSQL yêu cầu fixture booking mới và đích lab được cấp. Các bài Admin Bookings FE và WebSocket Notification có timeout ở một lượt chạy song song, sau đó suite chạy lại đạt. Xem phạm vi bằng chứng tại [test matrix](test-matrix.md) và [tasks](tasks.md).

## Preconditions và bằng chứng

| Điều kiện | Bằng chứng tại thời điểm review | Trạng thái |
| --- | --- | --- |
| D-01 · Baseline | BE `c2a1e93`, FE `e2bcef0`. BE 121/121, FE 124/124 và build đạt từ các snapshot riêng đã kiểm chứng ở Gate 1. Kết quả đó không bao hàm E2E liên repo. | `APPROVED_BY_HIEN` |
| D-02 · Demo provider | Thiết kế config server theo UUID, `FAIL_ONCE` theo lịch sử đã commit, reset bằng UUID mới. Chưa có xác nhận của Khánh và owner. | `APPROVED_BY_HIEN` |
| D-03 · FE intent | `sessionStorage` theo backend/user/booking, GET hợp lệ trước replay và xử lý `FAILED` cũ. Chưa có xác nhận của Khánh và owner. | `APPROVED_BY_HIEN` |
| D-04 · Recovery | Timeout 2 giây, deadline DB 30 giây, cùng-key replay và lệnh vận hành lab theo payment ID. Chưa có xác nhận của Khánh và owner. | `APPROVED_BY_HIEN` |
| D-05 · Spec và môi trường | BE giữ spec, FE tham chiếu SHA đã duyệt. Hiền dùng Node/npm trên Windows, Hiền/Nam kiểm chứng trên PostgreSQL test do nhóm cấp. Thạch phụ trách Docker/CI và cloud verification. Chưa có đích/quyền DB test hoặc staging được xác nhận. | `APPROVED_BY_HIEN` |

Chưa có bằng chứng phê duyệt từ người dùng. [Decision register Gate 1](gate-1-decisions.md) cập nhật phương án môi trường D-05 và giữ nguyên các trạng thái duyệt. [Baseline audit](baseline-audit.md) giữ nguồn bằng chứng lịch sử ở từng SHA. Checkout thực tế vẫn BE `e49f53a` và FE `3fe957b`, tách biệt khỏi baseline đề xuất.

## Kết quả workflow Spec Kit 1.4.4

| Skill Codex | Cách áp dụng và kết quả |
| --- | --- |
| `$speckit-plan` | Kiểm tra tên và `metadata.version` trong scaffold Codex, chạy `setup-plan.ps1 -Json` trên bản sao tạm. Lập [plan](plan.md), [research](research.md), [data model](data-model.md), [contracts](contracts/payment-http.md) và [quickstart](quickstart.md) theo mẫu 1.4.4. |
| `$speckit-checklist` | Chạy `check-prerequisites.ps1 -Json -Template checklist-template` trên bản sao tạm. Dùng tiêu chí chất lượng yêu cầu cho [checklist 12 mục](checklists/implementation.md), để reviewer xác nhận từng mục. |
| `$speckit-tasks` | Kiểm tra `setup-tasks.ps1 -Json` và kết quả nhận diện tài liệu thiết kế trên bản sao tạm. [Tasks](tasks.md) dùng ID tuần tự, dấu `[P]`, story, phase A–G và dependencies. |
| `$speckit-analyze` | Chạy `check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` trên bản sao tạm. Đọc chéo theo hướng dẫn skill và xác minh bằng kiểm tra liên kết/ID tại workspace. Các phát hiện bên dưới là kết quả phân tích tài liệu, chưa phải kết quả test triển khai. |

Scaffold đầy đủ và file trạng thái feature ở bản sao tạm. Workspace chỉ chứa constitution và tài liệu đặc tả hiện có cùng các tài liệu Gate 2 mới. Không có extension hook cần chạy trong scaffold được dùng.

## Cross-artifact analysis

| Kiểm tra | Kết quả đối chiếu |
| --- | --- |
| Constitution và scope | Các task giữ ba service, schema hiện có và H02. Media/review xuất hiện vì migration baseline, không mở rộng phạm vi sửa. T001 trở đi bị chặn chờ quyết định và review. |
| Spec–plan và FR–AC | 9/9 FR có AC, 18/18 AC khớp plan. D-01–D-05 phản ánh trực tiếp các giả định trong plan/research. |
| FR–task và AC–test | 9/9 FR có task triển khai, 18/18 AC có test dự kiến. 18 task có repo, ưu tiên, file, dependencies, FR/AC, expected result, verification và tiêu chí hoàn thành. 34 test đều có task tham chiếu. Mọi trường ràng buộc trong data model có task triển khai dẫn nguồn. [Traceability](traceability-matrix.md) |
| API backward compatibility | Cùng route, shape, status, key, JWT và request ID. Same-key `200 FAILED` dùng replay của attempt hiện hữu. GET `PENDING` stale vẫn chỉ đọc. Dùng envelope validation phía adapter cho response hỏng. |
| Transaction safety | Chuẩn bị trước provider, commit rồi gọi provider, finalize/recovery cùng thứ tự booking → payment. Dùng giờ DB sau lock, điều kiện `PENDING` và terminal bất biến. TC-06/07/19/25–28/33 phải chạy trên PostgreSQL thật. |
| Security và service ownership | Quyền kiểm tra trong Booking Service. Lab opt-in, nhận diện DB/role/fixture, đúng một UUID và sanitized audit. FE chỉ giữ key theo user/booking/backend, không tự đổi payment state. |
| Cross-repo và runtime | FE dựa trên contract BE, hai nhánh riêng và nguồn spec SHA. Node/npm Windows đủ cho code, unit và FE build sau duyệt. PostgreSQL/migration/browser chờ DB test đã cấp, Docker/preview xác minh riêng với Thạch. |
| Migration và demo isolation | Quickstart tách hai đích PostgreSQL test sạch và nâng cấp, giữ đúng DB/role trong upgrade. Test đo fixture ngoài allowlist, default mode, restart và reset. Schema 003 đủ cho thiết kế hiện tại. |

## Findings và độ nghiêm trọng

| ID | Severity | Phát hiện | Xử lý / trạng thái |
| --- | --- | --- | --- |
| G2-H01 | HIGH | Chưa có bằng chứng phê duyệt D-01 đến D-05. Bắt đầu implementation bây giờ sẽ bỏ qua các Gate và quyền sở hữu. | **OPEN.** Khánh và owner ghi approval, SHA và tham chiếu. Technical Reviewer duyệt checklist và kết luận Gate 2. |
| G2-H02 | HIGH · tích hợp | Nhóm chưa cấp hai đích PostgreSQL test và quyền mutation/recovery. Cần xác minh endpoint/branch, database, roles, TLS và quyền extension. | **OPEN cho PostgreSQL/E2E.** Nhóm cấp Neon test branch hoặc DB test riêng, Hiền/Nam xác minh theo quickstart. Việc cấp DB, Docker hoặc PostgreSQL local không chặn code/unit sau khi Gate 2 được duyệt. |
| G2-H03 | HIGH | Clock bắt đầu transaction có thể nằm trước lúc lấy lock. Process phiên bản cũ hoặc callback đến muộn có thể bỏ qua rào chắn. | **Đã xử lý trong thiết kế.** `clock_timestamp()` lúc insert/update, lock theo cùng thứ tự, conditional state, kiểm soát rollout. Runtime chưa chạy. T007/T013, TC-25–TC-28. |
| G2-H04 | HIGH | FE có thể nhận 5xx hoặc body lỗi sau commit, GET trả `FAILED` cũ, hoặc 401 của phiên cũ khi session đã đổi. | **Đã xử lý trong thiết kế.** Validate envelope, giữ key, GET gating, generation và kiểm tra session request trước logout. Runtime chưa chạy. T009–T011, TC-10–TC-15 và TC-31. |
| G2-M01 | MEDIUM | Sau khi tab mất storage, GET latest không thể trả lại key. | **Rủi ro được mô tả.** UI chỉ đọc `PENDING` và operator lab phục hồi đúng một ID theo T008/TC-16. D-03/D-04 còn chờ duyệt. |
| G2-M02 | MEDIUM | Fault test thiếu chốt sau commit hoặc dùng nhầm đích DB có thể cho bằng chứng sai. | **Đã xử lý trong thiết kế.** Quickstart tách hai đích test, xác minh endpoint/DB/role. Harness xác nhận row trước khi làm gián đoạn response/process. |
| G2-L01 | LOW | Scaffold đầy đủ mới ở bản sao tạm, người tiếp quản có thể nhầm các skill là lệnh shell có sẵn trong repo. | **Đã ghi rõ.** Thực hiện theo skill Codex `$speckit-*` từ integration 1.4.4. D-05 quản lý việc chia sẻ scaffold. |

Kết quả phân tích trước đó không ghi nhận CRITICAL. `G2-H01` vẫn chặn mở implementation. `G2-H02` chặn các bước PostgreSQL thật và browser E2E cho đến khi có quyền, đồng thời chặn dùng những kết quả này làm bằng chứng nghiệm thu. Docker build và cloud preview do Thạch xác minh riêng trước mốc cần bằng chứng deployment. Điều chỉnh môi trường giữ nguyên 9 FR, 18 AC, 18 task và 34 test case.

## Điều kiện chốt review

1. Khánh cùng các owner xác nhận D-01–D-05 và ghi bằng chứng phê duyệt cho từng quyết định.
2. Technical Reviewer xác nhận thứ tự công việc và điều kiện theo từng luồng, duyệt checklist và ghi kết luận Gate 2. Sau khi được duyệt, Hiền có thể bắt đầu code và unit test bằng Node/npm Windows.
3. Trước các bước có ghi DB/E2E, nhóm cấp hai đích PostgreSQL test và quyền, Nam xác nhận người được chạy recovery, owner FE kiểm đường browser real mode. Thạch xác minh Docker build và Render/Pages ở staging/preview đã được cấp quyền.

Bản điều chỉnh chỉ cập nhật phương án môi trường và phân công. Các test trong test matrix vẫn `PLANNED`, bằng chứng PostgreSQL/browser và Docker/cloud vẫn `UNVERIFIED`.
