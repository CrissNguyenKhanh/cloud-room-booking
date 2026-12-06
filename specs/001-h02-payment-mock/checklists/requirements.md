# Requirements checklist — H02 Payment MOCK

**Ngày kiểm tra** 06/12/2026 · **Kết luận** `NOT READY` để chuyển Gate 2

Dấu `[x]` ghi nhận nội dung đặc tả đã được đối chiếu. Kết quả nghiệm thu tính năng được ghi riêng khi có bằng chứng runtime.

## Chất lượng nội dung

- [x] Mục tiêu khách hàng, phạm vi trong/ngoài milestone, actor và ownership được nêu rõ.
- [x] User stories ưu tiên có điều kiện kiểm tra độc lập.
- [x] Phạm vi và roadmap phân biệt milestone đã xác nhận với mục `PROPOSED`.
- [x] Constitution dự thảo bao phủ 10 nguyên tắc và có trạng thái phê duyệt rõ.

## Yêu cầu và khả năng kiểm chứng

- [x] FR-001–FR-009 có mapping tới AC-01–AC-18, gồm 12 AC bắt buộc và hai AC mới cho stale recovery.
- [x] AC tách kết quả nghiệp vụ, lỗi HTTP và trạng thái chưa rõ khi lỗi mạng.
- [x] Có tình huống double-click, replay, reload, timeout sau `FAILED` cũ, ownership, cancelled, paid và sai amount.
- [x] Có tiêu chí kiểm chứng outcome xác định, cô lập booking và reset demo.
- [x] Contract giữ hai endpoint, strict payload, mã HTTP và quy ước request ID.
- [x] Audit ghi nguồn và giới hạn của 121 test BE `c2a1e93` và suite FE snapshot `e2bcef0`.

## Rà soát sau remediation

| Hạng mục | Kết quả rà soát Gate 1 | Bằng chứng còn cần |
| --- | --- | --- |
| Scope và chức năng | FR/AC giữ trong H02. Spec bao phủ demo, safe retry và stale recovery. | Nhóm chốt D-02–D-04. |
| AC testability | Có tình huống đầu vào, outcome, test case trước/sau deadline và trạng thái sau restart. | Gate 2 ánh xạ test case sang tasks. Gate 3 thu bằng chứng runtime. |
| API backward compatibility | BE hai snapshot giữ public payment contract và khớp adapter FE. Thiết kế recovery giữ status/header/body/route hiện có. | Test contract sau triển khai và kiểm chứng chạy qua HTTP thật. |
| Security và ownership | D-02 giới hạn quyền chọn kịch bản tại BE và phạm vi fixture. D-03 tách namespace user. D-04 giữ JWT/ownership và Booking Service sở hữu chuyển trạng thái. | Test non-owner, cấu hình sai môi trường và dữ liệu fixture cô lập. |
| Idempotency | GET latest chưa chứng minh quan hệ với key. Thiết kế cùng-key replay dựa vào contract và unique key hiện có. | Test reload, `FAILED` cũ, storage lỗi và replay sau mất response. |
| Concurrency | Đã rà soát thứ tự khóa, predicate `PENDING`, deadline DB và kết quả terminal bất biến. | Race recovery/finalize/cancel qua PostgreSQL thật. |
| Demo isolation | Hai đích PostgreSQL test, server opt-in, danh sách fixture và secret test được mô tả. | Xác nhận endpoint/role và quyền ghi, migrate hai trục và demo trên đích đã cấp. |
| Cross-repo | Ancestry, lockfile và adapter đã đối chiếu. BE 121/121 test và FE 124/124 ở đúng snapshot được ghi nhận. | Khánh xác nhận SHA. Browser/HTTP/PostgreSQL liên repo vẫn `UNVERIFIED`. |

## Điều kiện chuyển Gate 2

- [ ] D-01 xác nhận BE `c2a1e93` + FE `e2bcef0` và điểm tách nhánh.
- [ ] D-02 duyệt chỉ định kịch bản theo UUID fixture, cách tính lượt đầu và reset demo.
- [ ] D-03 duyệt `sessionStorage`, giữ riêng intent chưa rõ qua logout cùng tab và điều kiện GET trước replay.
- [ ] D-04 duyệt timeout 2 giây, deadline 30 giây, cùng-key recovery và đường vận hành khi mất key.
- [ ] D-05 duyệt constitution, nơi lưu spec, scaffold, phân công Node/npm Windows, đích PostgreSQL test hai trục và luồng Docker/cloud do Thạch phụ trách.

Tham chiếu [spec](../spec.md), [API contract](../api-contract.md), [baseline audit](../baseline-audit.md) và [decision register](../gate-1-decisions.md).
