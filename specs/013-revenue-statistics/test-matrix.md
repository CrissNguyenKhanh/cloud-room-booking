# Test matrix — FR–AC–Task–Test

| Runtime case | Task | Requirement | Scenario | Evidence layer |
| --- | --- | --- | --- | --- |
| 013/TC-01 | T01 | FR-01–03, AC tương ứng | Thu/hoàn theo từng timestamp, trạng thái, discount, chứng từ và service duplicate | PG + HTTP |
| 013/TC-02 | T02 | FR-04–05, AC tương ứng | Biên UTC+7, kỳ rỗng, tháng lẻ, kỳ so sánh, strict validation | PG + HTTP |
| 013/TC-03 | T03 | FR-06, AC tương ứng | Số lớn, snapshot một SELECT chỉ đọc, EXPLAIN representative | PG |
| 013/TC-04 | T04 | FR-07, AC tương ứng | RBAC hợp đồng, no-store, tracing, không PII và không mutation | PG + HTTP |
| 013/TC-05 | T05 | FR-08, AC tương ứng | ADMIN đăng nhập thật, lọc hai kỳ, cập nhật biểu đồ/bảng, xác nhận tiền | Chromium |
| 013/TC-06 | T06 | FR-08, AC tương ứng | Trống, lỗi PostgreSQL thật và retry | Chromium |
| 013/TC-07 | T07 | FR-08–09, AC tương ứng | CSV chính xác, desktop/mobile 360/1280 và cuộn vùng đối chiếu | Chromium + Vitest |
| 013/TC-08 | T08 | FR-01–09, AC tương ứng | 99 case trước, BE syntax/full suites, FE full suite và production build | Runtime matrix |

AC hậu tố a, b ánh xạ cùng FR theo [spec](spec.md). Unit/HTTP và Vitest kiểm contract biên, BigInt, roles, filter/async và CSV. Runtime PG đối chứng SELECT độc lập, EXPLAIN, khóa đọc. Browser chạy production bundle và DB thật.

Kết quả 013/TC-01 đến 013/TC-08 đều PASS. PostgreSQL/HTTP 4 case, Chromium 3 case, hồi quy 1 nhóm case. Tổng 107/107, trong đó 99 case từ 001–012. [Ma trận và ảnh trong artifact](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47778716113/artifacts/16041213159).
