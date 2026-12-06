# Gate 2 review — H12 Service Catalog

**Trạng thái hiệu lực** `APPROVED_BY_HIEN` cho triển khai độc lập · **Nghiệm thu runtime** `BLOCKED_ENVIRONMENT`

Hiền phê duyệt trực tiếp H12-D01–D03 theo chỉ thị DEVELOPMENT AUTHORIZATION trong chat ngày 06/12/2026, với BE `c2a1e93` và FE `e2bcef0`. Phạm vi là nhánh phát triển độc lập, unit/HTTP tests và build. Quyết định này không đại diện cho Khánh hoặc owner khác. Tài nguyên chung, số migration chính thức, PostgreSQL/E2E và tích hợp phát hành vẫn cần xác nhận tương ứng. Các ghi nhận review cũ bên dưới là lịch sử.

## Bằng chứng triển khai cục bộ ngày 06/12/2026

Windows, Node.js `v24.14.1`, npm `11.11.0`. Baseline BE `c2a1e93`, FE `e2bcef0`. Các thay đổi nằm trong worktree riêng, chưa có commit tính năng.

| Kiểm tra | Kết quả |
| --- | --- |
| BE `npm run check` | Đạt |
| BE `npm test` | 127 đạt, 1 harness PostgreSQL bỏ qua. Identity 9, Booking 68, Notification 50. |
| FE `npm run test:run -- --maxWorkers=4` | 148/148 đạt |
| FE `npm run build` | Đạt với cấu hình real mode và origin loopback. |
| PostgreSQL migration, fixture và browser real mode | `BLOCKED_ENVIRONMENT`. Đợi đích test riêng và quyền tương ứng. |
| Docker và cloud | Chưa chạy. Phối hợp với Thạch khi đến bước nghiệm thu phù hợp. |

H12 dùng `006_hotel_services.sql` tạm thời. Các refs đã kiểm tra có migration Booking đến số 005. Nhóm chốt số chính thức và kiểm ledger trước khi áp dụng. Các bài Admin Bookings FE và WebSocket Notification có timeout ở một lượt chạy song song, sau đó suite chạy lại đạt. Xem phạm vi bằng chứng tại [test matrix](test-matrix.md) và [tasks](tasks.md).

## Preconditions và baseline

| Quyết định | Chờ nhóm xác nhận | Trạng thái |
| --- | --- | --- |
| H12-D01 | Booking Service và trách nhiệm module, BE/FE SHA áp dụng, phối hợp giữ số migration. | `APPROVED_BY_HIEN` |
| H12-D02 | Public GET, hiển thị hai trạng thái, VND nguyên và giá miễn phí. | `APPROVED_BY_HIEN` |
| H12-D03 | Nội dung công bố, host ảnh, người được chạy fixture và phạm vi đích test. | `APPROVED_BY_HIEN` |

Đề xuất giữ **BE `c2a1e93` + FE `e2bcef0`** cho H02/H12. Các head đã đối chiếu với GitHub. `ad547e6` giữ route/payment core Booking nhưng thay đổi Platform/RBAC và một số schema khác. Chạy 22 test Payment/RBAC hiện có trên snapshot `ad547e6`, đạt 22/22 với fake/mocked dependencies. H02 chỉ bổ sung ghi chú tác động thực tế của RBAC vào baseline audit, D-01–D-05 giữ `PROPOSED`. [Research](research.md) · [Gate 1 decisions](gate-1-decisions.md)

## Workflow Spec Kit 1.4.4

Xác minh tên và version trong Codex scaffold. Dùng bản sao tạm của repo/constitution hiện có để chạy script chuẩn bị. Không có extension hook đã đăng ký trong scaffold dùng lần này.

| Skill | Bằng chứng thực hiện |
| --- | --- |
| `$speckit-plan` | `setup-plan.ps1 -Json` nhận diện H12. Soạn [plan](plan.md), [research](research.md), [data model](data-model.md), [contract](contracts/service-catalog-http.md) và [quickstart](quickstart.md) theo template 1.4.4. |
| `$speckit-checklist` | `check-prerequisites.ps1 -Json -Template checklist-template` chuẩn bị context. [Checklist triển khai](checklists/implementation.md) có 10 mục chất lượng tài liệu chờ reviewer. |
| `$speckit-tasks` | `setup-tasks.ps1 -Json` nhận đủ tài liệu thiết kế. [Tasks](tasks.md) gồm 15 mục phase A–F, có ID, repo, file, priority, dependencies, FR/AC và verification. |
| `$speckit-analyze` | `check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` nhận đầy đủ input. Sau đó đối chiếu nội dung và kiểm tra tự động traceability tại workspace. |

## Cross-artifact analysis

| Kiểm tra | Kết quả |
| --- | --- |
| Constitution và ownership | Giữ ba service độc lập. Commerce trong Booking sở hữu catalog, schema và file migration. FE dùng HTTP và chỉ hiển thị. Approval/fixture target/DB evidence có điều kiện riêng. |
| Spec–plan và traceability | Giữ nguyên 8 FR, 13 AC. Đối chiếu 8/8 FR → AC → task triển khai, 13/13 AC → test, 15/15 task có phương pháp kiểm chứng và 22/22 test có task tham chiếu. Có trích dẫn 7/7 trường data model trong task triển khai. [Traceability](traceability-matrix.md) |
| API và validation | `GET /api/v1/services`, stable order, danh sách rỗng, lỗi với request ID và projection public. Cột `price`/`status` ánh xạ wire `price_amount`/`availability_status`. `0` đi qua cùng validation và formatter. Fixture validator bổ sung policy ảnh so với các CHECK cơ bản. |
| RBAC và tương thích BE/FE | H12 đọc public theo đề xuất và giữ ranh giới auth. H02 owner-only giữ hai route. FE source phù hợp vai trò customer được normalize, smoke với Platform/RBAC vẫn là điều kiện khi chọn baseline đó. |
| Migration conflict và scope | Có case clean/upgrade/rerun và fixture idempotent. Chưa giữ số migration. Phạm vi Phase 1 không bao gồm orders, billing, admin, event hoặc revenue. |
| Môi trường và bằng chứng | Hiền dùng Node/npm trên Windows cho unit/HTTP fake và build. Các case PG/browser chờ đích được cấp. Docker/cloud phối hợp Thạch. Toàn bộ 22 test H12 là `PLANNED`; runtime `UNVERIFIED`. [Test matrix](test-matrix.md) |

## Findings

| ID | Severity | Hiện trạng và điều kiện xử lý |
| --- | --- | --- |
| G2-H12-01 | HIGH | **Mở.** H12-D01–D03 chưa có bằng chứng phê duyệt. Technical Reviewer giữ hồ sơ ở draft. |
| G2-H12-02 | HIGH | **Mở trước khi viết migration.** Booking đã từng có ba file khác nhau cùng số 003. Recheck refs và ledger, thống nhất số H12 với Nam/Thạch rồi mới lấy số cụ thể. |
| G2-H12-03 | HIGH khi chọn Platform/RBAC cho H02 | Payment routes kiểm owner nhưng chưa áp `payments.*` ở route boundary. Policy staff và quyền GET của `CUSTOMER` cần Khánh/Hiền xác nhận, kèm FE smoke với baseline mới. H12 public read là quyết định riêng. |
| G2-H12-04 | MEDIUM | DB test và quyền fixture chưa xác nhận. Điều này chặn evidence PostgreSQL/browser khi chạy các test loại đó. Unit/HTTP fake và build trên Windows vẫn khả thi sau Gate 2. |
| G2-H12-05 | MEDIUM | JSON parser của Booking đứng trước request context, nên lỗi parser có thể thiếu request ID ở cả hai baseline. Giữ scope H12 ở request sau routing và để Platform xử lý gap nền theo phạm vi riêng. |
| G2-H12-06 | LOW đối với H12 | Handoff ghi `/api/v1/reports/revenue*`, Module Boundaries ghi `/api/v1/manager/revenue*`. Hai đề xuất đã được ghi vào roadmap để chốt đúng milestone doanh thu. |

Không phát hiện điều khoản constitution bị vi phạm trong bản dự thảo. `NOT READY` do H12-D01–D03 chưa duyệt và chưa có sign-off. Trước triển khai SQL cần xác nhận số migration. Trước integration/E2E cần đúng đích PostgreSQL test được cấp. Các khóa trình tự này giữ nguyên tiêu chuẩn nghiệm thu.
