# Gate 3 · H02 Payment MOCK

**Phạm vi** Review độc lập và cây tích hợp trên BE `c2a1e93`, FE `e2bcef0` theo Spec Kit 1.4.4 và Hybrid SDD. **Implementation** Hoàn tất cục bộ. **Runtime acceptance** `BLOCKED_ENVIRONMENT`. Quyết định D-01–D-05 giữ `APPROVED_BY_HIEN` trong phạm vi phát triển nội bộ.

## Hợp đồng và kiểm chứng

| Phần | Kết quả review và bằng chứng |
| --- | --- |
| HTTP và quyền sở hữu | Giữ hai route `/api/v1/bookings/:id/payments` và `/api/v1/bookings/:id/payment`, body MOCK, key, `200/201`, replay header, error envelope và request ID. `payment.test.js` kiểm owner, non-owner, key sai booking, booking đã hủy, lỗi input và tránh tạo attempt mới cho booking đã paid. |
| Provider và fixture | Mặc định `SUCCESS`. Startup kiểm opt-in, NODE_ENV, đúng host/port/DB/role và UUID. Provider kiểm lại booking thuộc fixture trước khi nhận nhánh fail. `FAIL_ONCE` dựa trên lịch sử dưới booking lock; replay và active attempt không chọn lại kịch bản. Bài Node kiểm default, fixture khác, failure cố định, fail-once sau khi tạo lại app và kết quả trễ. |
| Reconciliation FE | Key lưu trước POST trong `sessionStorage` theo backend/user/booking. UI khóa double-click, giữ key khi timeout/network/5xx, chờ GET hợp lệ. GET `FAILED` cũ không xóa key mới. Adapter kiểm shape, booking, provider, currency và số tiền trước khi kết quả có thể xóa intent. Test bao phủ reload, storage lỗi, replay và 401 đến muộn. |
| Recovery DB | Thứ tự khóa booking → payment. SQL đặt mốc tạo và quyết định theo `clock_timestamp()`, conditional UPDATE theo ID, `PENDING`, provider và deadline. GET chỉ đọc. Same-key POST có thể phục hồi đúng hàng; key khác giữ active. Completion muộn chỉ trả terminal state. Partial unique index và constraint payment có sẵn từ 003. |
| Vận hành | CLI nhận một payment UUID, xác minh lab và fixture trước recovery. Harness PostgreSQL opt-in có chuẩn bị, restart ở lớp service, kiểm một attempt active và bảo toàn kết quả sau recovery/finalize. Hai lượt migration clean/upgrade, khóa đồng thời và browser real mode vẫn cần bằng chứng runtime. |

## Findings và sửa lỗi trên cây tích hợp

| Mức | Finding | Sửa và xác minh |
| --- | --- | --- |
| HIGH | Snapshot Platform đã định nghĩa `payments.*` nhưng hai route payment chưa dùng permission; ownership là lớp riêng. | Worktree `ad547e6` áp permission hiện hành cho POST và cho GET theo quyền đọc hoặc tạo payment trong phạm vi own. Giữ owner check, kiểm CUSTOMER/legacy USER, staff bị từ chối theo policy, JWT sai và request ID. Cây baseline giữ hợp đồng role hiện hữu. |
| MEDIUM | Adapter có thể nhận payment thuộc booking khác hoặc dữ liệu tiền sai kiểu và coi là kết quả đã xác nhận. | Kiểm đúng booking, MOCK, VND và số nguyên dương trước khi chuyển trạng thái. Vitest kiểm payload sai bị giữ ở lỗi `INVALID_RESPONSE`. |
| MEDIUM | Mock provider nhận trực tiếp nhánh fail từ caller nội bộ và lỗi provider có thể lộ message chi tiết. | Provider kiểm fixture tại biên gọi và service dùng lý do lỗi cố định. Test kiểm default, UUID khác, fixture hợp lệ, timeout và failure. |

## Độ bao phủ FR, AC và test

Giữ **9 FR, 18 AC, 18 tasks, 34 case**. Kết quả thực thi trên cây kết hợp và overlay Platform ghi ở [Phase 1 integration review](../phase1/integration-review.md). Bảng dưới đây ghi bằng chứng theo nhóm AC. [Task và traceability](tasks.md) · [Ma trận test](test-matrix.md)

| AC | Bằng chứng cục bộ | Phần cần runtime |
| --- | --- | --- |
| AC-01, AC-07 | Panel MOCK, reload/replay, booking status trong adapter và luồng My Bookings đã review. | Browser thật đi từ checkout qua kết quả và My Bookings. |
| AC-02–AC-06 | Fake HTTP kiểm 201/200, replay, retry, ownership và chống duplicate. Vitest kiểm double-click. | Số hàng, paid_at, retry, partial unique index và đồng thời qua kết nối PostgreSQL độc lập. |
| AC-08, AC-15, AC-16 | Timeout, 5xx, response invalid, GET gate, storage fail và key mới qua reload được kiểm cục bộ. | Commit DB rồi làm mất/thay phản hồi trong transport lab và xác nhận trạng thái browser. |
| AC-09–AC-14 | HTTP auth/cancel/body/amount, demo guard, retry đúng UUID và RBAC overlay. | Số hàng thực, rollback trước commit, restart, reset fixture và cancel/finalize race. |
| AC-17–AC-18 | Fake HTTP và kiểm mã về recovery, timeout, chống ghi đè terminal; harness đã có guard. | Restart tiến trình, mốc đồng hồ PostgreSQL sau khi lấy lock, hai thứ tự thắng và operator CLI trên lab. |

**24 case cần runtime** TC-02–TC-04, TC-06–TC-08, TC-12–TC-13, TC-16–TC-22, TC-24–TC-30, TC-32–TC-33. Fake HTTP, component và việc harness được discover không thay cho bằng chứng runtime. [Runbook](../phase1/runtime-verification-runbook.md)
