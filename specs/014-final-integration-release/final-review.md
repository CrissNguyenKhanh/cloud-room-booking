# Final Technical Review — Milestone 014

**Owner** Hiền · **Spec Kit** 1.4.4 · **Ngày** 07/12/2026

## Release readiness

| Trạng thái | Kết luận | Giới hạn |
| --- | --- | --- |
| A. Commerce Feature Completion | FEATURE COMPLETE 001–013 | Scope hiện tại dựa trên Payment MOCK và Billing read-only |
| B. Commerce Internal Acceptance | INTERNAL PASS | Standalone 107/107, có source và evidence độc lập |
| C. Cross-module Integration Readiness | CANDIDATE VERIFIED IN LAB · BLOCKED FOR INTEGRATION | Candidate 112/112 PASS, gồm 107 ca hồi quy và 5 ca 014; còn migration coordination, check-in/out writer, shared session/contracts |
| D. Shared Production Release Readiness | PENDING | CLOUD_VERIFICATION_PENDING; staging và quyết định nhóm chưa cấp |

## Source và chứng cứ

| Track | BE source | FE source | Runtime |
| --- | --- | --- | --- |
| Commerce standalone | `ceec4cced5911d2677c2a147122dca51e9389aaa` (Booking tree giữ nguyên trên nhánh bàn giao) | `5ea463084ed0548664aa61ca60da4cfd30587769` | `24322af6dd88ad596b4c2ab1870ed93fd524e973` · [run 47782620744](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47782620744) |
| Platform + Operations candidate | `2f29c2a5d0817ff4a773f7111c9ef8978721c375` | `1fa3117c958f503ad0c5cbf74b82805337e0fe24` | `41375793dac031d93b8b0ba9a0279ddacaa5e16e` · [run 47784348833](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47784348833) |

Branch bàn giao BE/FE `codex/014-final-integration-release`, branch thử nghiệm `codex/014-integration-candidate`, runtime `test/commerce-runtime-verification`. Baseline 013 và evidence 001–013 vẫn truy cập theo SHA lịch sử. Candidate giữ merge parent ad547e6 và 61d4720 trên BE, 33ca552e trên FE. [Audit và conflicts](baseline-audit.md)

## Regression

- Windows Node 24.14.1 / npm 11.11.0. Standalone BE 179 PASS, FE 224/224 PASS. Candidate BE 214 PASS (24 Identity, 137 Booking, 53 Notification), FE 237/237. BE mỗi track có 5 opt-in skips local; PostgreSQL lab chạy riêng harness có fixture.
- Syntax, `git diff --check` với CRLF provenance và production build PASS. FE package scripts chưa có lint. Credential scan theo mẫu trên diff đổi: các URL mật khẩu trùng mẫu local `.env.example` trong 013; các gói CI dùng biến sinh và mask, artifact chỉ giữ ảnh/tổng hợp.
- Chromium real mode rerun browser của 001–013, gồm checkout/payment/My Bookings, catalog/orders/management, Billing, Membership/Loyalty/Tiers, Refunds, Invoices/print, Promotion và Revenue. UX đối chiếu route guards, các trạng thái UI, dialog, retry/duplicate intent và viewport 360/1280. Focus và contrast được rà qua source, layout và screenshot; chưa thực hiện audit accessibility toàn diện.
- Route splitting giảm main FE standalone từ 524,27 xuống 508,56 kB. Candidate 529,79 kB với route Operations, warning 500 kB giữ nguyên. Revenue query candidate 52.731 ms trên 65.000 bản ghi synthetic trong lab. Kiểm pagination/limit, sort ổn định, query totals tránh join nhân bản, Booking row lock trước Payment; không thêm cache hoặc migration index report.

## Platform RBAC và Operations

- Candidate kiểm `payments.create/read/manage`, `promotions.manage`, `membership.read_own/manage`, `services.order_own/manage` và `reports.read` theo policy thực tế. Guard tự phục vụ membership kiểm Customer và ownership riêng. Guard server kiểm trạng thái sống/session version với Identity, không cấp Platform Admin cho MANAGER. Thử khóa, đổi role, token hết hạn và thử lại bằng phiên hợp lệ.
- Provision MANAGER và RECEPTIONIST bằng API staff của Identity trong lab với ADMIN đã xác thực. Chromium kiểm MANAGER mở Revenue và bị từ chối Admin; RECEPTIONIST mở quản lý đơn và Operations, bị từ chối Revenue; khách bị chặn khỏi workspace staff.
- Refund giữ Booking → Payment lock, kiểm stays và đơn dịch vụ trước quyết định. Lab chạy lịch ghi stay thắng khóa trước, refund trả 409. Với stay CHECKED_OUT, service COMPLETED vẫn có dư nợ trên Billing. Nhánh Nam hiện không có HTTP writer check-in/out để kiểm chiều refund thắng, và settlement chờ contract.
- Clean, upgrade Commerce và Platform, rerun, fixture và DB constraints đã chạy trên PostgreSQL 17. Operations gốc/shared cần điều phối ledger riêng. [Migration reconciliation](migration-reconciliation.md)
- Notification nhận một lần BOOKING_CREATED và BOOKING_CANCELLED qua refund-and-cancel/replay. Event mới deferred. Revenue dùng /api/v1/reports/revenue; tài liệu module boundaries cần đồng bộ. [Handover inventory](handover.md)

## Docker và Cloud

Ba image được build từ context đúng candidate SHA qua runner hosted. Compose chạy PostgreSQL cô lập, migration/seed startup, health/ready trên cả ba service và DNS nội bộ. Ledgers 2/15/3. [Docker job](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47784348833/job/146510722586). Cloud staging chưa được cấp quyền. [Runbook](handover.md)

## Findings và evidence

- Đã sửa import LoadingState trùng, giữ hai nhóm menu, chống dùng phiên Commerce cũ từ Identity, và cập nhật harness lấy hồ sơ qua /users/me đúng Platform.
- [Findings](findings.md) · [Demo](demo.md) · [PR drafts](pr-drafts.md) · [Checklist yêu cầu](checklists/requirements.md)
- [Standalone artifact](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47782620744/artifacts/16043991227) SHA-256 `109e42691fba265fe998440fd7056750afafde80de7272bff86952828c11b159`.
- [Candidate artifact](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47784348833/artifacts/16043954645) SHA-256 `0293af57aed23120feabd37938aa013cf0584c4c6fb0451b0aa35e2b0bf036ed`. [Runtime job](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47784348833/job/146510723029).
- Artifact tổng hợp giữ 30 ngày. Bản cục bộ được kiểm SHA-256 và lưu ảnh đã dùng trong review.

QA ảnh production: desktop Revenue của MANAGER dùng dữ liệu tổng hợp từ regression, có số stress-test rất lớn xuống dòng; dùng khoảng ca 013/TC-05 để demo giá trị đối chiếu dễ đọc. Mobile 360 cho RECEPTIONIST và checkout giữ cuộn trong bảng và layout trang. [Ma trận/captures](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47784348833/artifacts/16043954645).
