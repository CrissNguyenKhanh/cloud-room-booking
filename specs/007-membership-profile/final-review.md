# Final Review · Membership Profile 007

**Owner** Hiền · **Phạm vi** phát triển nội bộ · **Release CloudStay** `NOT READY`.

## Source và thiết kế

| Repo | Baseline 006 | Source 007 dùng trong kiểm thử |
| --- | --- | --- |
| BE | `876eadc7010bcf6eba8794ba88e87b0d0e4b6eff` | `466abe7cb8da420d66ed47c05b51ada5aa730cb4` |
| FE | `fb1ca87509fae0190b7d84086b6a65854b65d4df` | `7bf6e806d184e936b7bc2e98d80fe5380e2ea4f5` |
| Lab | `a308fdd721faa6b0efedc560ae53938137467274` | Xem runtime evidence bên dưới |

- Booking Service sở hữu dữ liệu. Identity giữ profile và cung cấp trạng thái tài khoản qua HTTP. Membership chứa UUID, user UUID unique, mã CS sinh từ UUID thành viên, status, joined_at, updated_at và version. Không có dữ liệu định danh trùng hoặc FK cross-schema.
- Opt-in chủ động và xác nhận trước khi ghi. Unique user constraint điều phối INSERT đồng thời. POST lặp giữ hồ sơ, kể cả INACTIVE. PATCH kiểm version và giữ nguyên mã/ngày khi tạm dừng hoặc kích hoạt lại.
- CUSTOMER/legacy USER đọc hồ sơ mình và ghi qua hai action giới hạn sau khi xác minh tài khoản Identity hiện hành. ADMIN đọc own và dùng staff fallback. MANAGER/ADMIN có tra cứu staff theo mã, trạng thái và phân trang. Quyết định thêm quyền ghi dùng chung còn mở.
- UI đặt trong menu tài khoản và trang quản lý Commerce, tái sử dụng loading/error controls, dialog focus và layout. 007 không triển khai điểm, hạng, quyền lợi hoặc mutation staff.
- 7 FR, 12 AC, 9 task và 9 test case. [Đặc tả](spec.md) · [Technical plan](plan.md) · [Contract](contracts/membership-http.md) · [Traceability](test-matrix.md)

## Local verification

| Kiểm tra | Kết quả |
| --- | --- |
| Node 24/npm trên Windows · BE syntax và full suite | PASS. 161 test PASS và 5 PostgreSQL opt-in skip trong lệnh mặc định. |
| FE Vitest | 205/205 PASS, 42 tệp. |
| Vite production build real mode | PASS. Chunk chính 503,48 kB còn cảnh báo kích thước. Hai route Membership tải theo chunk riêng. |

## Runtime verification

**61 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** 52/52 regression 001–006 và 9/9 Membership. Booking 001–010 chạy clean, upgrade 009→010 và rerun trong PostgreSQL 17 cô lập. Năm harness opt-in trước đó thực thi và PASS. BE 161 PASS, FE 205/205, syntax và Vite build PASS.

Các hàng sau thuộc run `47669526886`, BE lab `581a3c56c7fa6d2e3fbd83f501b661dcbc140e07`, đúng source Booking 007, và FE `7bf6e806d184e936b7bc2e98d80fe5380e2ea4f5`. Artifact có ma trận đủ 61 case, log và ảnh Chromium. Giữ riêng kết quả H12-CR-01 và checkpoint 006. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47669526886) · [Artifact 15995803086](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47669526886/artifacts/15995803086) · [Bằng chứng 52/52 của 006](../006-billing-integration/final-review.md)

| Case | Kết quả | Bằng chứng |
| --- | --- | --- |
| 007/TC-01 | PASS | owner and absence reads are private and preserve all rows and row versions |
| 007/TC-02 | PASS | concurrent explicit enrollment arbitrates through PostgreSQL and preserves one member code |
| 007/TC-03 | PASS | JWT, role, input and live Identity refusals leave Membership rows unchanged |
| 007/TC-04 | PASS | concurrent status CAS preserves original code and rejects stale writes |
| 007/TC-05 | PASS | manager and administrator staff lookup is scoped, paginated, and read-only |
| 007/TC-06 | PASS | 010 clean and 009 upgrade verify ledger, safe rerun, constraints and preserved Commerce data |
| 007/TC-07 | PASS | customer real opt-in, retry, reversible membership and layout without new payment or order |
| 007/TC-08 | PASS | administrator real staff lookup, filtering, empty, error retry and detail on both viewports |
| 007/TC-09 | PASS | 52 prior runtime cases, BE/FE full suites, syntax and production build |

Chromium chạy ba service thật, login qua Identity và dùng database lab. Khách chưa tham gia xem lời mời, hủy dialog không tạo hồ sơ, xác nhận tạo hồ sơ rồi tạm dừng/kích hoạt lại giữ mã và ngày tham gia. ADMIN lọc, tìm và xem chi tiết từ Booking API. Cả hai luồng kiểm retry sau lỗi PostgreSQL thật và kiểm layout 360/1280 px.

## Findings và remediation

- Lượt `47669155141` có 60/61 PASS, gồm 52/52 regression. Staff Chromium TC-08 dừng ở locator chọn ô lọc trạng thái. Harness được chỉnh để định vị trong form và kiểm status, prefix cùng dữ liệu trả về từ Booking trước khi đối chiếu UI. [Run đầu](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47669155141)

## Phối hợp tích hợp

- 010 của Membership và 006–009 vẫn `TEMPORARY_MIGRATION_VERSION`. Git refs quan sát không dùng số 010. Operations có số 004 ở nhánh riêng, cần phối hợp sắp thứ tự trước tích hợp.
- Identity checkpoint provision legacy USER và ADMIN. Browser dùng hai role này, còn CUSTOMER canonical và MANAGER được kiểm bằng JWT test tại Booking. Quy trình provision MANAGER, wiring shared RBAC và revocation đầy đủ còn phụ thuộc Platform. Identity 006 không cung cấp session_version ở endpoint trạng thái.
- Xác nhận chính sách tham gia, quyền ghi cục bộ và trạng thái Membership với nhóm trước tích hợp. Các phụ thuộc checkout, settlement và xác minh cloud của 006 còn mở.
- Roadmap nội bộ tiếp theo 008 Loyalty Points, 009 Membership Tiers & Benefits, 010 Refunds, 011 Invoices, 012 Vouchers & Promotions, 013 Revenue Statistics, 014 Final Integration & Release. Phase và priority nhóm giữ mức đề xuất. [Roadmap](../../docs/commerce-membership-roadmap.md)
