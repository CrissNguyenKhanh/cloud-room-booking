# Checklist yêu cầu triển khai — H12

**Trạng thái** `DRAFT` · **Mục đích** Technical Reviewer đánh giá tính đủ của tài liệu. Kết quả test ghi riêng trong [test matrix](../test-matrix.md).

## Ownership và phạm vi

- [ ] CHK001 Đã có bằng chứng duyệt H12-D01–D03, cùng owner, SHA và quy tắc giữ số migration sau khi kiểm các nhánh song song? [Research](../research.md)
- [ ] CHK002 Đã mô tả ranh giới read-only, public access và chỗ tách H12 khỏi ordering, billing, administration, notification và H02? [Plan](../plan.md)
- [ ] CHK003 Đã phân biệt policy Platform/RBAC với enforcement hiện có và baseline đã đối chiếu nguồn với cặp đã chạy thực tế? [Research](../research.md)

## Contract và dữ liệu

- [ ] CHK004 Public fields, stable order, 0 VND, hai trạng thái, empty/error và request ID có tiêu chí cụ thể? [Contract](../contracts/service-catalog-http.md)
- [ ] CHK005 Validation và SQL ghi rõ cùng miền giá/status/currency, null ảnh và mapping tên cột sang wire? [Data model](../data-model.md)
- [ ] CHK006 Clean/upgrade, trùng tiền tố, bảo toàn ledger và điều kiện fixture repeatable trên đúng DB test được mô tả? [Quickstart](../quickstart.md)
- [ ] CHK007 Có tiêu chí cho frontend real/mock, validation khi dữ liệu sai, retry nếu lỗi, fallback ảnh, responsive và keyboard/focus? [Spec](../spec.md)

## Evidence và Gate

- [ ] CHK008 Mỗi FR và AC có task/test, các task có dependency và bước verification rõ? [Traceability](../traceability-matrix.md)
- [ ] CHK009 Tách unit/HTTP fake khỏi PostgreSQL/browser và cloud verification, đồng thời ghi đích được phép? [Test matrix](../test-matrix.md)
- [ ] CHK010 Technical Reviewer chốt phát hiện CRITICAL/HIGH và điều kiện mở triển khai? [Gate 2 review](../gate-2-review.md)
