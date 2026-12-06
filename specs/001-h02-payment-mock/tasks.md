# Tasks triển khai — H02 Payment MOCK

**Trạng thái** Triển khai độc lập theo `APPROVED_BY_HIEN` · **Nghiệm thu runtime** `BLOCKED_ENVIRONMENT`

`BE` = `cloud-room-booking`, `FE` = `MiroCloudFE`. Đường dẫn theo root của repo được ghi. `P0` là yêu cầu cốt lõi/điều kiện kỹ thuật, `P1` là regression và hoàn tất review, đều nằm trong milestone. `[P]` cho phép chạy song song sau khi xong dependencies, với file hoặc môi trường tách biệt. Các story US-01–US-05 giữ theo [spec](spec.md). Tiêu chí kiểm thử ở [test matrix](test-matrix.md).

## Tiến độ triển khai cục bộ

BE `c2a1e93` và FE `e2bcef0`. Hai worktree độc lập trên nhánh `codex/h02-payment-mock-demo`. T006/T008 hoàn tất mã harness và CLI. Kiểm chứng kết quả ghi, concurrency và recovery trên PostgreSQL thuộc T013. T017–T018 cần bổ sung evidence runtime và xác nhận review. Bằng chứng từng lớp có trong [test matrix](test-matrix.md).

## Gate 3

T016 đã kiểm lại trên cây phối hợp H12. T017 có hồ sơ review cục bộ; T017–T018 vẫn mở cho evidence runtime, Git SHA đặc tả và review phát hành. T002/T013–T015 tiếp tục `BLOCKED_ENVIRONMENT`. Remediation nằm trong worktree tích hợp. [Final review](final-review.md) · [Kết quả chạy cây kết hợp](../phase1/integration-review.md)

## Phase A — Baseline và môi trường

Chốt baseline rồi tách việc phát triển Node/npm trên Windows với việc cấp đích PostgreSQL test.

- [x] T001 — Chốt Git SHA và điểm tách nhánh
  - **Priority / repo** `P0` · BE + FE
  - **File** BE `specs/001-h02-payment-mock/plan.md`, `gate-1-decisions.md`; FE chưa cần sửa file.
  - **Dependencies** Gate 2 approval và quyết định D-01–D-05
  - **Trace** FR-001, FR-004, FR-005, FR-007, FR-009 · AC-01, AC-02, AC-04, AC-07, AC-17 · TC-29, TC-30, TC-32
  - **Expected result** Ghi chính xác SHA, log approvals và owner. Tạo nhánh dự kiến riêng từ commit đã duyệt chỉ sau khi Gate 2 mở.
  - **Verification** `git status --short --branch`, `git rev-parse HEAD`; đối chiếu D-01–D-05 và hai record review.
  - **Done when** Technical Reviewer chấp thuận, cả hai nhánh đúng SHA, working tree gốc giữ nguyên.

- [ ] T002 — Xác nhận hai đích PostgreSQL test và chuẩn bị runtime Windows · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE + FE
  - **File** BE/FE scratch `.env.local` theo `quickstart.md`, BE `scripts/start-local-backend.mjs` dùng từ candidate. Ghi bằng chứng đích test không chứa credential.
  - **Dependencies** T001
  - **Trace** FR-006, FR-007, FR-008, FR-009 · AC-09, AC-13, AC-17 · TC-23, TC-29, TC-30
  - **Expected result** Hai đích test sạch/nâng cấp do nhóm cấp, ưu tiên Neon branch test qua kết nối direct TLS. Node/npm Windows và Vite origin đúng. Sau khi đích và quyền ghi được duyệt, ghi nhận bootstrap sạch 001–005 để T013 có schema kiểm thử và T014 có ledger đối chiếu.
  - **Verification** `node --version`, `npm --version`, đọc `current_database()`, `current_user`, phiên bản/extension trên đích được cấp; đối chiếu cấu hình, ledger và `/ready` theo Quickstart.
  - **Done when** Owner DB và Nam xác nhận endpoint, database, role, quyền ghi theo từng trục, cùng đích cho recovery. Hiền có thể viết code và chạy unit/build sau Gate 2 trong lúc chờ T002 bàn giao DB. Thạch phụ trách luồng Docker/cloud riêng.

## Phase B — Backend demo provider

Chứng minh outcome xác định và tái sử dụng transaction hiện có.

- [x] T003 [P] [US-02] — Viết test provider và lab guard trước
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/tests/payment-provider.test.js`.
  - **Dependencies** T001
  - **Trace** FR-007, FR-008 · AC-02, AC-03, AC-04, AC-13 · TC-03, TC-04, TC-22, TC-23
  - **Expected result** Test có case default, fixture ngoài danh sách, config invalid và outcome xác định. Test cho hành vi mới có thể đỏ trước T004/T005.
  - **Verification** `node --test tests/payment-provider.test.js` tại Booking Service; TC-03, TC-04, TC-22, TC-23.
  - **Done when** Reviewer thấy precondition, outcome, lý do fail dự kiến và kiểm tra bảo toàn fixture khác.

- [x] T004 [US-05] — Khai báo cấu hình server và provider MOCK
  - **Priority / repo** `P0` · BE
  - **File** Sửa `services/booking-service/src/config/env.js`, `services/payment-provider.js` và `app.js` dưới `services/booking-service/src/`.
  - **Dependencies** T003
  - **Trace** FR-007, FR-008 · AC-02, AC-03, AC-13 · TC-02, TC-03, TC-22, TC-23
  - **Expected result** Default `SUCCESS`. Map server-only với opt-in, non-production, lab target và UUID hợp lệ. Tuân thủ `DemoScenario.booking_id` và `DemoScenario.mode` trong [data-model.md](data-model.md).
  - **Verification** `node --test tests/payment-provider.test.js` tại Booking Service; TC-02, TC-03, TC-22, TC-23.
  - **Done when** Provider không nhận outcome từ public request, cấu hình sai từ chối trước khi chạy.

- [x] T005 [US-02] — Chọn lượt đầu dựa trên lịch sử đã commit
  - **Priority / repo** `P0` · BE
  - **File** Sửa `services/booking-service/src/services/payment-service.js`, `src/repositories/booking-repository.js` dưới Booking Service.
  - **Dependencies** T004
  - **Trace** FR-001, FR-004, FR-006, FR-007, FR-008 · AC-04, AC-05, AC-06, AC-09, AC-11, AC-12, AC-13 · TC-04, TC-06, TC-07, TC-08, TC-21, TC-22
  - **Expected result** Tra key và active payment trước, đọc lịch sử dưới booking lock rồi insert. Giữ `Booking.id`, `Booking.user_id`, `Booking.total_price`, `Payment.id`, `Payment.booking_id`, `Payment.user_id`, `Payment.idempotency_key`, `Payment.provider`, `Payment.currency` và `Payment.amount` theo [data-model.md](data-model.md).
  - **Verification** `node --test tests/payment.test.js tests/payment-provider.test.js` tại Booking Service; TC-04, TC-06–TC-08, TC-21, TC-22.
  - **Done when** Cùng key, booking ngoài fixture, rollback và restart giữ semantics theo D-02. Chưa cần migration.

## Phase C — Backend stale recovery

Thử gap sau commit trước finalize và cô lập thao tác vận hành.

- [x] T006 [P] [US-03] — Viết harness và test race/restart PostgreSQL
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/tests/payment-recovery.integration.test.js`.
  - **Dependencies** T001.
  - **Trace** FR-004, FR-006, FR-009 · AC-05, AC-06, AC-10, AC-14, AC-17, AC-18 · TC-06, TC-07, TC-16, TC-19, TC-25, TC-26, TC-27, TC-28, TC-33
  - **Expected result** Test opt-in với DB thật, tự từ chối đích ngoài lab, các kết nối độc lập. Chốt sau commit và trước finalize trong test harness, không đưa fault controls vào route sản phẩm.
  - **Verification** `node --check tests/payment-recovery.integration.test.js` tại Booking Service. Khi có DB test đã cấp, chạy `node --test tests/payment-recovery.integration.test.js` cho TC-06, TC-07, TC-16, TC-19, TC-25–TC-28, TC-33 tại T013.
  - **Done when** Harness có guard đích và kịch bản cả hai thứ tự thắng. Kiểm chứng trạng thái DB thuộc T013 và không phải điều kiện để bắt đầu viết T007.

- [x] T007 [US-03] — Triển khai deadline, finalize và recovery cùng key
  - **Priority / repo** `P0` · BE
  - **File** Sửa `services/booking-service/src/services/payment-service.js`, `src/repositories/booking-repository.js` dưới Booking Service.
  - **Dependencies** T005, T006
  - **Trace** FR-003, FR-004, FR-006, FR-009 · AC-06, AC-09, AC-10, AC-11, AC-14, AC-17, AC-18 · TC-08, TC-18, TC-19, TC-25, TC-26, TC-27, TC-28, TC-33
  - **Expected result** Timeout monotonic 2 giây, update với giờ DB và đúng ID dưới booking→payment. Giữ `Booking.status`, `Payment.status`, `Payment.created_at`, `Payment.updated_at`, `Payment.paid_at`, `Payment.provider_transaction_id` và `Payment.failure_reason` theo [data-model.md](data-model.md). Chuẩn hóa cả nhánh xử lý unique conflict.
  - **Verification** Chạy `node --test tests/payment.test.js` trên Windows. Test với PostgreSQL thật cho TC-18, TC-19, TC-25–TC-28 và TC-33 chạy ở T013 khi T002 xong.
  - **Done when** Trước deadline có thể success, tại/sau deadline không ghi success. Replay, terminal state và cancel đúng contract.

- [x] T008 [US-03] — Cung cấp thao tác recovery một ID trong lab
  - **Priority / repo** `P0` · BE
  - **File** Tạo `services/booking-service/scripts/recover-mock-payment.js`; tái sử dụng domain transaction từ T007.
  - **Dependencies** T007
  - **Trace** FR-006, FR-008, FR-009 · AC-09, AC-13, AC-17, AC-18 · TC-16, TC-26, TC-28
  - **Expected result** CLI Booking xác nhận opt-in, quyền/đích DB lab và UUID fixture; đúng payment UUID, audit đã che, không charge. Giữ các trường `Payment.id`, `Payment.booking_id`, `Payment.provider`, `Payment.status`, `Payment.created_at` theo [data-model.md](data-model.md).
  - **Verification** TC-16 và TC-28 qua test harness/CLI trong lab đã xác nhận.
  - **Done when** Zero-write đối với DB sai, fixture sai, chưa stale hoặc terminal. Recovery thành công sửa đúng một row.

## Phase D — Frontend lifecycle

Giữ intent qua reload và chặn stale response.

- [x] T009 [P] [US-03] — Lưu intent theo đúng scope và khôi phục qua reload
  - **Priority / repo** `P0` · FE
  - **File** Tạo `src/components/payments/paymentIntentStorage.js` và `src/components/payments/paymentIntentStorage.test.js`.
  - **Dependencies** T001
  - **Trace** FR-004, FR-005 · AC-05, AC-07, AC-08, AC-15, AC-16 · TC-05, TC-14, TC-15, TC-31
  - **Expected result** Giữ `PaymentIntent.backend`, `PaymentIntent.user_id`, `PaymentIntent.booking_id` và `PaymentIntent.key` theo [data-model.md](data-model.md). Persist trước POST, handling storage lỗi, cleanup terminal và namespace login/logout theo D-03.
  - **Verification** `npm run test:run -- src/components/payments/paymentIntentStorage.test.js`; TC-14, TC-15, TC-31.
  - **Done when** Khôi phục đúng key trong tab, namespace khác không lấy được, không có TTL dọn intent chưa rõ.

- [x] T010 [P] [US-03] — Giữ contract adapter và chặn response auth lỗi thời
  - **Priority / repo** `P0` · FE
  - **File** Sửa `src/api/http/payments.js`, `src/api/client.js`; tạo `src/api/http/payments.test.js`, sửa `src/api/client.test.js`.
  - **Dependencies** T001
  - **Trace** FR-002, FR-005, FR-006 · AC-07, AC-08, AC-09, AC-15, AC-16 · TC-10, TC-11, TC-12, TC-13, TC-17, TC-31, TC-34
  - **Expected result** Dùng envelope hợp lệ có `data` và trạng thái đã biết. `INVALID_RESPONSE` giữ intent. Auth client chỉ phát logout nếu 401 thuộc session đã gửi request và session đó còn hiện hành.
  - **Verification** `npm run test:run -- src/api/http/payments.test.js src/api/client.test.js`; TC-10–TC-13, TC-31, TC-34.
  - **Done when** Hai endpoint giữ contract, GET `null` hợp lệ tách được với body lỗi, 401 cũ không logout user mới.

- [x] T011 [US-01] [US-02] [US-03] — Gắn lifecycle vào panel và booking result
  - **Priority / repo** `P0` · FE
  - **File** Sửa `src/components/payments/PaymentPanel.jsx`, `PaymentPanel.test.jsx`, `src/pages/BookingResultPage.jsx`. Thêm `src/pages/BookingResultPage.test.jsx` nếu cần cho stale booking response.
  - **Dependencies** T009, T010
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-07, AC-08, AC-10, AC-11, AC-12, AC-15, AC-16 · TC-01, TC-03, TC-04, TC-05, TC-09, TC-10, TC-11, TC-14, TC-15, TC-16, TC-31, TC-32
  - **Expected result** Giữ design system, hiển thị MOCK và “Thử lại thanh toán”, khóa đồng bộ, scope/generation cho GET/POST và booking load. GET hợp lệ trước mỗi replay thủ công.
  - **Verification** `npm run test:run -- src/components/payments/PaymentPanel.test.jsx`; bổ sung file test trang result nếu cần và các case TC-01, TC-05, TC-09–TC-11, TC-14–TC-16, TC-31.
  - **Done when** Không auto-retry, không mất key với FAILED cũ/5xx, paid luôn khóa và stale responses không ghi đè scope hiện tại.

## Phase E — Integration và concurrency

Kiểm chứng contract và invariant PostgreSQL với dữ liệu thật.

- [x] T012 [US-04] — Đối chiếu contract HTTP Booking
  - **Priority / repo** `P0` · BE
  - **File** Sửa `services/booking-service/tests/payment.test.js` và dùng `specs/001-h02-payment-mock/contracts/payment-http.md`.
  - **Dependencies** T007
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-006, FR-007, FR-008, FR-009 · AC-02, AC-03, AC-04, AC-05, AC-06, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-17, AC-18 · TC-02, TC-03, TC-04, TC-06, TC-08, TC-17, TC-18, TC-19, TC-20, TC-21, TC-24, TC-26, TC-33, TC-34
  - **Expected result** Giữ shape/status/header/error envelope, ownership, amount và thứ tự cancelled/key validation. Bổ sung coverage lỗi và replay stale.
  - **Verification** `node --test tests/payment.test.js` tại Booking Service; TC-02–TC-04, TC-17–TC-21, TC-24, TC-33, TC-34.
  - **Done when** HTTP cases ghi rõ expected code/envelope và request ID. Trạng thái FAILED nghiệp vụ không bị đánh đồng với lỗi HTTP.

- [ ] T013 — Chạy race và recovery trên PostgreSQL thật · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE
  - **File** BE `services/booking-service/tests/payment-recovery.integration.test.js`; ghi bằng chứng ở section nghiệm thu trong `gate-2-review.md` sau triển khai.
  - **Dependencies** T002, T008, T012
  - **Trace** FR-004, FR-006, FR-007, FR-008, FR-009 · AC-05, AC-06, AC-09, AC-10, AC-13, AC-14, AC-17, AC-18 · TC-06, TC-07, TC-16, TC-17, TC-18, TC-19, TC-22, TC-25, TC-26, TC-27, TC-28, TC-33
  - **Expected result** Kiểm chứng same/different key, non-owner, cancel, lost key, restart, timing và terminal state qua kết nối độc lập.
  - **Verification** `node --test tests/payment-recovery.integration.test.js` với đích PostgreSQL test đã cấp, từ Windows hoặc runner được nhóm chỉ định. Kiểm đếm DB cho TC-06, TC-07, TC-16–TC-19, TC-22, TC-25–TC-28, TC-33.
  - **Done when** Có evidence DB thật, kiểm số row và sạch scope test. Dừng process lab của bài race trước khi chuyển sang T014.

- [ ] T014 — Chạy migration sạch và upgrade fixture · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE
  - **File** Dùng BE `services/*/scripts/migrate.js`, `services/*/db/migrations/` theo snapshot và `quickstart.md`. Ghi ledger/evidence vào review record.
  - **Dependencies** T013
  - **Trace** FR-001, FR-004, FR-006, FR-007, FR-008, FR-009 · AC-02, AC-06, AC-12, AC-13, AC-17 · TC-29, TC-30
  - **Expected result** Xác nhận lần bootstrap sạch từ T002, kiểm rerun và hoàn tất 001–003 → 004–005 trên đích test upgrade riêng với fixture, readiness và rerun migration. Giữ nguyên đích DB/role ở hai bước upgrade.
  - **Verification** `node --env-file=.env.local services/booking-service/scripts/migrate.js` và runner Identity/Notification tương ứng trên đúng snapshot/đích đã cấp. Kiểm ledger theo TC-29/TC-30.
  - **Done when** Có ID/amount/status trước và sau, ledger đúng, mọi process cũ đã dừng, không thêm migration mới.

## Phase F — E2E và regression

Xác nhận luồng người dùng và các chức năng đang có.

- [ ] T015 — Chạy browser E2E real mode và lỗi sau commit · `BLOCKED_ENVIRONMENT`
  - **Priority / repo** `P0` · BE + FE
  - **File** Dùng FE `src/pages/BookingResultPage.jsx`, `PaymentPanel.jsx` và BE `quickstart.md`; harness test đặt trong scratch hoặc tái sử dụng harness được owner duyệt.
  - **Dependencies** T011, T014
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-009 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-11, AC-12, AC-15, AC-16, AC-17 · TC-09, TC-10, TC-12, TC-13, TC-14, TC-32
  - **Expected result** Browser, backend HTTP và PostgreSQL thật cùng booking. Dùng lab transport có bằng chứng commit trước khi bỏ/thay phản hồi. Ghi FAILED rồi retry SUCCEEDED.
  - **Verification** BE `npm run dev:local` với DB test đã cấp. FE `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` với real mode trỏ vào ba origin local. TC-12, TC-13, TC-32.
  - **Done when** Evidence liên repo có SHA, request IDs che dữ liệu và số attempt thật. H02 demo có retry thành công và reload nhất quán.

- [x] T016 [P] — Chạy regression, syntax và FE build
  - **Priority / repo** `P1` · BE + FE
  - **File** Dùng `package.json` BE/FE cùng scripts hiện có; chỉ sửa lỗi nằm trong phạm vi các file H02 nếu phát hiện.
  - **Dependencies** T011, T012
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, FR-009 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18 · TC-34
  - **Expected result** Hiền kiểm suite các service, FE test/build và diff bằng Node/npm trên Windows. Regression cơ bản không bật harness DB thật của T013; Docker build và deployment do Thạch xác minh riêng tại T018.
  - **Verification** BE `npm run check`, `npm test`; FE `npm run test:run`, `npm run build`; `git diff --check` cả hai repo.
  - **Done when** Ghi command, SHA, số test và lỗi nếu có. Không ghi PASS cho test chưa chạy.

## Phase G — Documentation và final review

Thu bằng chứng và chuẩn bị review tách biệt theo repo.

- [ ] T017 — Chốt evidence bundle và liên kết spec
  - **Priority / repo** `P1` · BE + FE
  - **File** BE `test-matrix.md`, `traceability-matrix.md`, `quickstart.md`; FE `docs/backend-integration.md` tham chiếu Git SHA spec đã được duyệt khi có.
  - **Dependencies** T015, T016
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, FR-009 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18 · TC-29, TC-30, TC-32, TC-34
  - **Expected result** Đối chiếu từng AC với evidence, ghi PASS/FAIL/UNVERIFIED có căn cứ. FE trỏ spec nguồn BE đã được duyệt.
  - **Verification** Review traceability và đối chiếu SHA/command/PG evidence của TC-29, TC-30, TC-32 và TC-34.
  - **Done when** Bằng chứng đầy đủ cho review, không ghi test runtime từ fake. Tham chiếu FE có SHA thật hoặc ghi rõ đang chờ SHA.

- [ ] T018 — Technical review cuối và chuẩn bị PR riêng
  - **Priority / repo** `P1` · BE + FE
  - **File** BE `gate-2-review.md`, checklist implementation; FE `docs/backend-integration.md` và diff nhánh tính năng.
  - **Dependencies** T017
  - **Trace** FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, FR-009 · AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18 · TC-34
  - **Expected result** Reviewer xác nhận scope, contract, ownership, không secret, migration và evidence Gate 3. PR từng repo liên kết cùng spec. Thạch ghi riêng Docker build/CI và Render staging/Cloudflare Pages preview theo quyền đã cấp, Hiền phối hợp smoke test. Kết quả này không thay cho bằng chứng PostgreSQL/E2E.
  - **Verification** `git status --short --branch`, `git diff --check`, tra review record cùng evidence từng AC. Đối chiếu log Docker build theo service, SHA, `/health`/`/ready`, Pages `dist` và CORS/WebSocket origin trong runbook Thạch phụ trách.
  - **Done when** Review ghi kết luận và mục tồn đọng. Chỉ commit/push/merge khi được ủy quyền.

## Trình tự review và lane song song

Sau T001, Hiền có thể làm T003, T006, T009 và T010 trong lúc nhóm cấp hai đích test theo T002. T007 đợi durable provider và mã harness, còn execution PostgreSQL tại T013 đợi T002. T013 và T014 phối hợp dùng đúng đích, dừng process cũ trước upgrade. T016 chạy bằng Node/npm trên Windows. Luồng Docker/cloud do Thạch xác minh riêng. Điều kiện mở triển khai xem [Gate 2 review](gate-2-review.md).
