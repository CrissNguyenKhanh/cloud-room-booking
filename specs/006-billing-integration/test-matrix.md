# Test matrix · 006

Runtime 8/8 PASS. [Final review và bằng chứng](final-review.md)

| Case | AC | Lớp | Bằng chứng mong đợi |
| --- | --- | --- | --- |
| TC-01 | AC-01, AC-02, AC-11 | BE, PG | Phòng chưa paid, không dịch vụ, miễn phí và hủy với phí dịch vụ. |
| TC-02 | AC-02–AC-05 | BE, PG | Nhiều trạng thái. Dòng snapshot giữ nguyên khi giá danh mục thay đổi. H02 SUCCEEDED chỉ giảm room due. |
| TC-03 | AC-06 | BE, PG, FE | Từ chối dữ liệu sai/tràn, bỏ ảnh hưởng client amount, giữ nguyên VND và không hiển thị thành công giả. |
| TC-04 | AC-07 | HTTP, PG | Guest, subject/UUID lỗi, owner và foreign, missing/foreign cùng envelope. |
| TC-05 | AC-08 | HTTP, PG | Quyền staff, deny ngoài quyền, response tối thiểu, no-store, HTTP mutation không có route. |
| TC-06 | AC-09 | PG | Trước/sau commit và reads đồng thời. Cột tổng và dòng nhất quán, không insert/update thêm. |
| TC-07 | AC-04, AC-05, AC-10 | FE, browser | Khách và staff đọc summary thật, trạng thái trả tiền phòng/ phí dịch vụ khác nhau, reload/retry, 360/1280. |
| TC-08 | AC-12 | BE, FE, PG, browser | Full BE/FE/build, 44 case đã reconciliation, H02 và schema 001–009 kiểm lại. |

## Traceability

| FR | AC | Task | Test |
| --- | --- | --- | --- |
| FR-001 | AC-01, AC-04, AC-11, AC-12 | T002, T003, T006, T008 | TC-01, TC-02, TC-08 |
| FR-002 | AC-02, AC-03, AC-05 | T002, T003, T005, T006 | TC-01, TC-02, TC-07 |
| FR-003 | AC-04, AC-06, AC-11 | T002–T004, T006 | TC-01–TC-03 |
| FR-004 | AC-07 | T002, T003, T006 | TC-04 |
| FR-005 | AC-08 | T002, T003, T006 | TC-05 |
| FR-006 | AC-09, AC-12 | T002, T006, T008 | TC-06, TC-08 |
| FR-007 | AC-10 | T004, T005, T007 | TC-07 |
