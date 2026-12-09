# Checklist yêu cầu triển khai — H02

**Mục đích** Technical Reviewer đánh giá chất lượng và tính đủ của tài liệu Gate 2 · **Ngày** 06/12/2026 · **Trạng thái** `DRAFT`

`[x]` do reviewer xác nhận tiêu chí tài liệu. Kết quả chạy thử ghi riêng trong [test matrix](../test-matrix.md).

## Phạm vi và phê duyệt

- [ ] CHK001 Đã ghi căn cứ phê duyệt D-01–D-05, SHA hai repo và chủ thể sở hữu mỗi quyết định? [Gate 1 decisions](../gate-1-decisions.md)
- [ ] CHK002 Phạm vi H02, ngoại lệ và điểm dừng ghi rõ đến mức có thể phân biệt task hợp lệ với media, review, H12 hoặc Phase 2? [Plan](../plan.md)
- [ ] CHK003 Đường dẫn spec nguồn theo SHA, ownership và quan hệ phụ thuộc BE/FE được ghi đủ để review hai PR độc lập? [Tasks](../tasks.md)

## Contract, quyền và đồng thời

- [ ] CHK004 Criteria phân biệt `201` tạo, `200` replay/active, lỗi HTTP và trạng thái `FAILED` nghiệp vụ có đầy đủ nguồn đối chiếu? [Contract](../contracts/payment-http.md)
- [ ] CHK005 Quyền chọn kịch bản demo, cho phép theo UUID, mặc định, thời điểm tiêu thụ lượt đầu và reset fixture được định nghĩa rõ? [Plan](../plan.md)
- [ ] CHK006 Điều kiện trước, tại và sau deadline, thứ tự lock, dữ liệu khi timeout và terminal bất biến có tiêu chí đo được? [Data model](../data-model.md)
- [ ] CHK007 Đường recovery khi mất key ghi đúng phạm vi DB/role/fixture, một payment ID, thao tác zero-write khi điều kiện không hợp lệ và yêu cầu audit? [Contract](../contracts/payment-http.md)
- [ ] CHK008 Quy tắc giữ key khi kết quả mơ hồ, GET gating, logout/reload, storage không khả dụng và stale response được làm rõ? [Plan](../plan.md)

## Bằng chứng và traceability

- [ ] CHK009 Mỗi FR có AC và task thực hiện, mỗi AC có test, và test bổ sung về migration/concurrency có điều kiện bắt đầu, outcome và lớp bằng chứng? [Traceability](../traceability-matrix.md)
- [ ] CHK010 Hai trục migration ghi đầy đủ ledger, dữ liệu cũ hỗ trợ, setup độc lập và giới hạn khi chạy lặp? [Quickstart](../quickstart.md)
- [ ] CHK011 Đã định nghĩa cách phân biệt code kiểm chứng bằng fake với browser/HTTP/PostgreSQL thật, kể cả sau commit và restart? [Test matrix](../test-matrix.md)
- [ ] CHK012 Đã xử lý mọi phát hiện CRITICAL/HIGH còn mở, và Technical Reviewer ghi kết luận trước khi thực thi task? [Gate 2 review](../gate-2-review.md)
