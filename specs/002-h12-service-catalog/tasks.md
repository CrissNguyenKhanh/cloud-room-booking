# Tasks triển khai — H12 Service Catalog

**Trạng thái** Triển khai độc lập theo `APPROVED_BY_HIEN` · **Nghiệm thu runtime** `BLOCKED_ENVIRONMENT`

`BE` là `cloud-room-booking`, `FE` là `MiroCloudFE`. `[P]` là task có thể chạy song song sau các dependency nếu file hoặc đích test tách biệt. File dưới đây đã được đối chiếu với thay đổi cục bộ. Test IDs tham chiếu [test matrix](test-matrix.md).

## Tiến độ triển khai cục bộ

BE `c2a1e93` và FE `e2bcef0`. Hai worktree độc lập trên nhánh `codex/h12-service-catalog`. T001/T003 hoàn tất cho nhánh nội bộ với `006_hotel_services.sql` tạm thời. Các refs đã kiểm tra có migration Booking đến 005. Đối chiếu lại refs và ledger trước khi nhóm chốt số chính thức. T011 đã có mã harness opt-in. T015 cần bổ sung evidence runtime, SHA đặc tả đã commit và review. Bằng chứng từng lớp có trong [test matrix](test-matrix.md).

## Gate 3

T014 đã kiểm lại trên cây phối hợp H02. T015 có hồ sơ review cục bộ; phần runtime, SHA đặc tả và review phát hành vẫn mở. T002/T011–T013 tiếp tục `BLOCKED_ENVIRONMENT`. T003 dùng `TEMPORARY_MIGRATION_VERSION` 006. Remediation nằm trong worktree tích hợp. [Final review](final-review.md) · [Kết quả chạy cây kết hợp](../phase1/integration-review.md)

## Phase A — Baseline và phối hợp migration

Xác nhận quyết định rồi tách công việc Windows khỏi việc bàn giao DB test.

- [x] T001 — Chốt baseline, ownership và số migration
  - **Priority / repo** `P0` · BE + FE
  - **File** BE `gate-1-decisions.md`, `research.md`, `plan.md` của H12, FE refs đã duyệt.
  - **Dependencies** H12-D01–D03 và Gate 2 approval
  - **Trace** FR-001, FR-002, FR-007, FR-008 · AC-01, AC-02, AC-10, AC-12 · TC-16, TC-17, TC-21
  - **Expected result** Ghi phê duyệt H12-D01–D03, SHA hai repo và số migration được phối hợp với Nam/Thạch. Nếu baseline đổi sang Platform/RBAC, ghi hướng smoke auth tương ứng.
  - **Verification** `git ls-remote --heads origin`, `git rev-parse`, `git ls-tree` và đối chiếu ledger đích trước khi áp dụng.
  - **Done when** Technical Reviewer đã duyệt triển khai, baseline và số migration có bằng chứng.

- [ ] T002 [P] — Xác nhận quyền và hai đích PostgreSQL test · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE + FE
  - **File** BE/FE scratch `.env.local`, quy trình [quickstart](quickstart.md).
  - **Dependencies** T001
  - **Trace** FR-002, FR-007 · AC-02, AC-06, AC-10 · TC-16, TC-17, TC-18
  - **Expected result** Owner cấp đích clean/upgrade, role riêng và quyền migration/fixture. Ghi đích đã xác nhận. Việc bàn giao DB tách khỏi viết code/unit.
  - **Verification** Đối chiếu endpoint đã cấp và read-only `current_database()`, `current_user`, phiên bản, extension và ledger.
  - **Done when** Hai đích test được nhận diện và có đủ quyền cho E. Credential chỉ nằm trong môi trường test cục bộ.

## Phase B — Schema và fixture

Giữ dữ liệu trong một bảng Booking và kiểm soát thao tác operator.

- [x] T003 [US-01] — Tạo một migration Booking đã phối hợp số
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/db/migrations/006_hotel_services.sql`.
  - **Dependencies** T001
  - **Trace** FR-002, FR-003, FR-007, FR-008 · AC-02, AC-03, AC-04, AC-10, AC-12, AC-13 · TC-15, TC-16, TC-17, TC-22
  - **Expected result** Tạo `HotelService.id`, `HotelService.name`, `HotelService.description`, `HotelService.image_url`, `HotelService.price`, `HotelService.currency`, `HotelService.status` theo [data-model.md](data-model.md). Khoanh đúng schema Booking và giữ migration cũ.
  - **Verification** Review SQL và kiểm `git diff --check`; chạy TC-15–TC-17 sau khi T002 cấp đích. Không cần DB để viết/review SQL.
  - **Done when** Migration dễ kiểm, unique number đã duyệt, constraints đúng domain và phù hợp runner.

- [x] T004 [US-01] — Tạo fixture runner test-only có thể chạy lại
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/scripts/seed-service-catalog-fixtures.js` và `services/booking-service/tests/service-catalog-fixture.test.js`.
  - **Dependencies** T003
  - **Trace** FR-002, FR-003, FR-005, FR-007 · AC-02, AC-03, AC-04, AC-08, AC-11, AC-13 · TC-15, TC-18
  - **Expected result** Validate fixture bằng Zod hiện có và guard đích. Giữ `HotelService.id`, `HotelService.name`, `HotelService.description`, `HotelService.image_url`, `HotelService.price`, `HotelService.currency`, `HotelService.status` theo [data-model.md](data-model.md). Upsert các UUID cố định trong một transaction.
  - **Verification** `node --test tests/service-catalog-fixture.test.js` tại Booking. Kiểm TC-15/TC-18 trên PG ở E sau khi có quyền.
  - **Done when** Không tự seed khi startup, cấu hình không phù hợp bị chặn trước ghi, rerun không tạo trùng.

## Phase C — Backend repository, service và API

Thực hiện list public và kiểm chứng boundary Booking.

- [x] T005 [US-01] — Tạo truy vấn list và public projection
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/src/modules/commerce/service-catalog-repository.js`.
  - **Dependencies** T003
  - **Trace** FR-002, FR-003, FR-007, FR-008 · AC-02, AC-03, AC-04, AC-06, AC-10, AC-12 · TC-02, TC-04, TC-06, TC-22
  - **Expected result** Select đúng field công khai của `HotelService` và alias `HotelService.price`/`HotelService.status` theo [data-model.md](data-model.md). Sắp xếp `name ASC, id ASC`, trả cả hai trạng thái.
  - **Verification** Review query và test repository stub tại T007. Kiểm TC-22 trên PG ở E.
  - **Done when** Không query bảng khác, không thêm tham số SQL từ client, trả mảng kể cả rỗng.

- [x] T006 [US-01] — Gắn service/controller và route public
  - **Priority / repo** `P0` · BE
  - **File** Tạo `src/modules/commerce/service-catalog-service.js`, `service-catalog-controller.js`, sửa `src/routes/index.js` và `src/app.js` dưới `services/booking-service/`.
  - **Dependencies** T005
  - **Trace** FR-001, FR-002, FR-007 · AC-01, AC-02, AC-06, AC-07, AC-10 · TC-01, TC-02, TC-06, TC-07, TC-10
  - **Expected result** Service giữ DTO, controller trả `{data}`, route GET public và error chuẩn. Log lỗi driver phía BE, không thay auth/outbox/route H02.
  - **Verification** `node --check` từng JS H12, `npm run check` ở BE root. Kiểm TC-01, TC-02, TC-06, TC-07, TC-10 bằng suite T007.
  - **Done when** GET public dùng dependency injection hiện có, không có write handler, error và request ID tương thích.

- [x] T007 [US-03] — Kiểm HTTP contract BE bằng fake repository
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/tests/service-catalog.test.js`.
  - **Dependencies** T006
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-06, AC-07, AC-10, AC-12, AC-13 · TC-01, TC-02, TC-04, TC-06, TC-07, TC-10, TC-21, TC-22
  - **Expected result** Supertest kiểm guest, Bearer, projection, ordered list theo fixture, empty, 500 và request ID. Test method ghi không gọi catalog repo.
  - **Verification** `node --test tests/service-catalog.test.js` tại Booking Service. Kiểm TC-01, TC-02, TC-06, TC-07, TC-10.
  - **Done when** Test chạy độc lập DB, ghi rõ fake không chứng minh ORDER BY thật, migration hoặc constraints.

## Phase D — Frontend adapter, page và components

Dùng lại thiết kế CloudStay và HTTP client hiện có.

- [x] T008 [P] [US-01] — Gắn HTTP adapter và mapping H12
  - **Priority / repo** `P0` · FE
  - **File** Tạo `src/api/http/serviceCatalog.js` và `src/api/http/serviceCatalog.test.js`, gắn trong `src/api/http/index.js` và dùng pattern `mapping.js`.
  - **Dependencies** T001
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-06, AC-07, AC-10, AC-12, AC-13 · TC-01, TC-02, TC-03, TC-06, TC-07, TC-12, TC-13, TC-14
  - **Expected result** Dùng Booking client, kiểm envelope/field/currency/status/giá trước camelCase. Giữ giá 0, đưa malformed vào error, tách `data:[]` khỏi response sai.
  - **Verification** `npm run test:run -- src/api/http/serviceCatalog.test.js`; TC-02, TC-03, TC-06, TC-13.
  - **Done when** Không thay adapter H02, không phụ thuộc dữ liệu mock cho danh mục, một list request cho lượt tải.

- [x] T009 [P] [US-02] — Tạo thẻ danh mục và ảnh fallback theo CloudStay
  - **Priority / repo** `P1` · FE
  - **File** Tạo `src/components/services/ServiceCatalogCard.jsx` và `ServiceCatalogCard.test.jsx`, dùng style CloudStay với CSS phạm vi H12 ở `src/pages/serviceCatalog.css`.
  - **Dependencies** T001
  - **Trace** FR-002, FR-003, FR-005, FR-006, FR-007 · AC-02, AC-03, AC-04, AC-08, AC-09, AC-11 · TC-02, TC-03, TC-04, TC-08, TC-09, TC-11
  - **Expected result** Giá VND chính xác, plain text, ảnh đồng nhất và fallback, cả hai nhãn khả dụng, không CTA đặt. Tái sử dụng CSS/layout pattern và formatter sau khi validate.
  - **Verification** `npm run test:run -- src/components/services/ServiceCatalogCard.test.jsx`; TC-03, TC-04, TC-08, TC-11.
  - **Done when** Dữ liệu và status đọc được cả khi ảnh hỏng, giữ chuẩn focus/typography của CloudStay.

- [x] T010 [US-01] [US-02] — Gắn `/services` vào navigation và luồng tải
  - **Priority / repo** `P0` · FE
  - **File** Tạo `src/pages/ServiceCatalogPage.jsx`, `ServiceCatalogPage.test.jsx`, sửa `src/App.jsx` và `src/components/common/Header.jsx`.
  - **Dependencies** T008, T009
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13 · TC-01, TC-05, TC-06, TC-07, TC-09, TC-12, TC-13, TC-14, TC-19, TC-20
  - **Expected result** Dùng main layout, link Dịch vụ, state components, retry và bỏ response cũ. Mock/offline dùng trạng thái không tải được. Không tự truy cập Render hoặc hardcode.
  - **Verification** `npm run test:run -- src/pages/ServiceCatalogPage.test.jsx`; TC-01, TC-05–TC-09, TC-12–TC-14.
  - **Done when** Guest/real/mock đi đúng luồng, lỗi và empty khác nhau, FE không ghi DB.

## Phase E — Integration testing

Áp dụng migration và kiểm contract trên DB thật khi có quyền.

- [ ] T011 — Chạy kiểm chứng schema và fixture trên PostgreSQL · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/tests/service-catalog.integration.test.js`. Dùng migration, runner/fixture T003/T004 và [quickstart](quickstart.md).
  - **Dependencies** T002, T004, T007
  - **Trace** FR-002, FR-003, FR-005, FR-007, FR-008 · AC-02, AC-03, AC-04, AC-06, AC-08, AC-10, AC-11, AC-12, AC-13 · TC-15, TC-16, TC-17, TC-18, TC-22
  - **Expected result** Opt-in DB test đã cấp. Kiểm clean, upgrade 001–005, constraints, rerun migration và fixture, sắp xếp và bảo toàn dữ liệu cũ.
  - **Verification** `node --test tests/service-catalog.integration.test.js` với đích test đã duyệt, Node migration runner và đối chiếu DB/ledger TC-15–TC-18, TC-22.
  - **Done when** Bằng chứng đúng đích, ghi ledger/data trước-sau, no-op khi target/permission sai, kết quả không dựa trên fake.

- [ ] T012 — Đối chiếu adapter với Booking HTTP và DB thật · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE + FE
  - **File** Dùng BE `services/booking-service/src/routes/index.js`, FE `src/api/http/serviceCatalog.js` và contract H12.
  - **Dependencies** T010, T011
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-06, AC-07, AC-10, AC-12, AC-13 · TC-01, TC-02, TC-06, TC-07, TC-10, TC-19, TC-22
  - **Expected result** Xác nhận FE real mode đọc đúng Booking origin, GET public, zero/empty/order/error và route H02 đang giữ nguyên. Không dùng mock để nghiệm thu integration.
  - **Verification** `npm run dev:local` tại BE với đích test, dùng browser/HTTP client và so row DB. TC-01, TC-02, TC-06, TC-07, TC-10, TC-22.
  - **Done when** Có request ID, status, projection và bằng chứng DB thật cho các case cần.

## Phase F — Browser E2E, regression và documentation

Thu bằng chứng và chuẩn bị Technical Review.

- [ ] T013 — Chạy browser E2E real mode trên Windows · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE + FE
  - **File** Dùng FE `src/pages/ServiceCatalogPage.jsx` và steps trong `quickstart.md`, BE catalog đã chạy với DB test.
  - **Dependencies** T012
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13 · TC-09, TC-19, TC-20
  - **Expected result** Guest đọc catalog, hai trạng thái, zero, mobile/desktop, keyboard, fallback ảnh, retry, reload sau cập nhật fixture có quyền.
  - **Verification** FE `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`, TC-09, TC-19, TC-20.
  - **Done when** Evidence có SHA, browser, HTTP và row DB test, dữ liệu nhạy cảm đã che.

- [x] T014 [P] — Chạy syntax check, regression và FE build
  - **Priority / repo** `P1` · BE + FE
  - **File** BE/FE `package.json` theo scripts hiện có, phạm vi diff của milestone.
  - **Dependencies** T007, T010
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13 · TC-21
  - **Expected result** Chạy suite cục bộ độc lập với PostgreSQL runtime. Xác minh các luồng hiện có và test/catalog regression.
  - **Verification** BE `npm run check`, `npm test`; FE `npm run test:run`, `npm run build`; `git diff --check` ở hai repo.
  - **Done when** Ghi SHA, exit code và số bài thực thi. PostgreSQL/browser có evidence riêng.

- [ ] T015 — Hoàn thiện evidence, tài liệu FE và review
  - **Priority / repo** `P1` · BE + FE
  - **File** H12 `test-matrix.md`, `traceability-matrix.md`, review record; FE `docs/backend-integration.md` trỏ spec SHA sau duyệt.
  - **Dependencies** T013, T014
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13 · TC-16, TC-17, TC-19, TC-20, TC-21
  - **Expected result** Đối chiếu AC, ownership, scope và PR riêng. Thạch ghi Docker/Render/Pages verification theo quyền cấp khi tới bước triển khai.
  - **Verification** Review evidence TC-16, TC-17, TC-19–TC-21, diff và liên kết spec theo SHA.
  - **Done when** Reviewer có bằng chứng từng lớp, findings disposition và kết luận Gate tương ứng.

## Lane song song

Sau T001, có thể làm FE adapter/card và schema/code BE trong khi owner cấp DB theo T002. T011 chờ DB test. T012/T013 theo sau migration/fixture. T014 không phụ thuộc việc bàn giao DB test. Docker build và cloud verification là lane do Thạch phối hợp. [Gate 2 review](gate-2-review.md)
