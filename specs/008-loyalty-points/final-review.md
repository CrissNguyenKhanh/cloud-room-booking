# Final Review · Loyalty Points 008

**Owner** Hiền · **Phạm vi** phát triển nội bộ · **Release CloudStay** `NOT READY`.

## Baseline và source

| Repo | Baseline 007 | Source 008 dùng kiểm thử |
| --- | --- | --- |
| BE | `5a4d0c6f46e92b0e88b8624c6c35d358cd19606a` | `bec6e727da6933a38ac5e628678dfc92a6b504cc` |
| FE | `7bf6e806d184e936b7bc2e98d80fe5380e2ea4f5` | `751dd203c21d806636de933ce5c0cd67e8022b4b` |
| Runtime | `27ef18776d6ac0801c60527081efa66a9105fb1a` | Xem runtime evidence bên dưới |

## Chính sách và review

- Policy nội bộ `ROOM_MOCK_V1` dùng tỷ lệ 10.000 VND tiền phòng đủ điều kiện được 1 điểm, làm tròn xuống mỗi payment. Mốc thử nghiệm 00:00 ngày 06/12/2026, UTC+7, áp dụng cho transition mới sau khi 011 hoạt động. Payment quá khứ, phí dịch vụ chưa thu, PENDING, FAILED và thành viên INACTIVE không ghi điểm. Quy tắc và mốc hiệu lực chính thức giữ PROPOSED.
- Booking Service sở hữu ledger append-only. Earn row lưu Payment UUID, Membership UUID, amount VND, tỷ lệ, policy version, membership version, số điểm và thời gian. Constraint unique theo payment và FK nội bộ. Thiết kế có thể mở rộng reversal bằng loại transaction riêng trong Refunds.
- Trigger PostgreSQL trong cùng giao dịch H02 ghi khi UPDATE thật sự chuyển PENDING→SUCCEEDED. Lock order Booking → Payment → Membership → ledger. Status update chỉ giữ Membership. Enrollment chưa commit ở thời điểm lookup không đủ điều kiện. Lỗi ledger rollback success, H02 giữ attempt PENDING để recovery theo hạn cũ.
- Read API own và staff giữ quyền Membership 007, không mở rộng shared RBAC. Một snapshot cho balance và history, chia BIGINT bằng số nguyên trong PostgreSQL, tổng trả string. History có pagination thứ tự created_at/id. UI khách và staff dùng cùng panel, hiển thị nguồn tiền phòng MOCK, số dư, tổng điểm và lịch sử.
- 7 FR, 13 AC, 9 task và 11 test case. [Spec](spec.md) · [Data model](data-model.md) · [API](contracts/loyalty-http.md) · [Traceability](test-matrix.md)

## Local verification

| Phép kiểm | Kết quả |
| --- | --- |
| Windows Node 24/npm · BE syntax và full suite | PASS. 163 test PASS và 5 PostgreSQL opt-in skip trong suite mặc định. |
| FE full Vitest | 207/207 PASS, 43 tệp. |
| Vite production build | PASS. Main chunk 504,73 kB còn cảnh báo kích thước. Panel Loyalty tải cùng lazy routes Membership. |

## Runtime verification

**72 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** 61/61 regression 001–007 và 11/11 Loyalty. PostgreSQL 17 cô lập, ba service thật và Chromium real mode. Booking 001–011 clean, nâng riêng 010→011, rerun và ledger PASS. Năm harness opt-in cũ tiếp tục PASS. Full regression BE 163, FE 207/207, syntax và production build PASS.

Các case dưới đây thuộc run `47673303891`, BE runtime `61d01bd77a5b78a852ffdc526ff4cdc6cfdf2c08` và FE `751dd203c21d806636de933ce5c0cd67e8022b4b`. Artifact có ma trận 72 case, log và ảnh browser. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47673303891) · [Artifact 15997079433](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47673303891/artifacts/15997079433) · [Bằng chứng 61/61 trước đó](../007-membership-profile/final-review.md)

| Case | Kết quả | Bằng chứng |
| --- | --- | --- |
| 008/TC-01 | PASS | eligible room-only floor, no points for failure, pending, inactive or historical payment |
| 008/TC-02 | PASS | competing payment finalizations and HTTP replay award once with unique-source protection |
| 008/TC-03 | PASS | enrollment not yet committed is ineligible, enrollment committed before finalize earns |
| 008/TC-04 | PASS | Membership update and payment hold both lock orders, then reactivation earns |
| 008/TC-05 | PASS | ledger rejection rolls back success; stale recovery never earns and new attempt can earn |
| 008/TC-06 | PASS | BIGINT floor and totals are exact beyond JavaScript safe integers, with stable pages and immutable entries |
| 008/TC-07 | PASS | actual API scopes Membership Loyalty reads, authorizes staff and exposes only public transaction fields |
| 008/TC-08 | PASS | 011 clean and 010 upgrade preserve Commerce data, keep empty ledger and safely rerun |
| 008/TC-09 | PASS | customer enrolls, pays, reloads, replays, fails, pauses and earns after reactivation |
| 008/TC-10 | PASS | authenticated Admin sees empty and earned history and retries a real PostgreSQL read error |
| 008/TC-11 | PASS | 61 prior runtime cases, full suites, syntax and production build |

TC-05 kiểm riêng bên ghi ledger bị lỗi và rollback payment, stale recovery, late result, retry mới, cùng provider timeout cho thành viên ACTIVE. TC-06 dùng fixture PostgreSQL tới BIGINT tối đa để xác minh chia, tổng và API giữ số chính xác khi tổng vượt giới hạn JavaScript. Hai case browser kiểm khách và ADMIN ở 360/1280 px, replay, reload, failed, INACTIVE, reactivation, lịch sử và retry sau lỗi PostgreSQL. Fixture 25.999 VND cộng 2 điểm và payment 40.000 VND sau kích hoạt lại cộng thêm 4 điểm.

## Findings và remediation

- Lượt đầu `47672856422` đã qua migration 011 và hai case Chromium. Harness PostgreSQL gọi prepare thiếu MockPaymentProvider, dẫn tới 62/72 PASS. Lượt `47673136748` dùng MockPaymentProvider hiện có và đạt 72/72. Lượt cuối bổ sung test thành viên ACTIVE có provider timeout và kết quả đến muộn. Không thay đổi source payment H02 để sửa harness. [Run đầu](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47672856422) · [Run sau khi sửa harness](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47673136748)

## Phối hợp tích hợp

Migration 006–011 giữ `TEMPORARY_MIGRATION_VERSION`. Tỷ lệ và mốc chương trình, shared RBAC và provisioning MANAGER, checkout/settlement, điều phối migration và cloud verification còn cần nhóm phối hợp. Browser dùng legacy USER và ADMIN. MANAGER được kiểm bằng JWT lab tại HTTP. Milestone 009 vẫn PROPOSED. [Roadmap](../../docs/commerce-membership-roadmap.md)
