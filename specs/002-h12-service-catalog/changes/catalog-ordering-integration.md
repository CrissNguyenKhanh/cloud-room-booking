# H12-CR-01 · Catalog H12 và luồng đặt 003

**APPROVED_BY_HIEN** cho phát triển tích hợp nội bộ ngày 06/12/2026. Quyết định tích hợp tài nguyên và chính sách dùng chung thuộc nhóm.

| Phạm vi | Yêu cầu được áp dụng |
| --- | --- |
| H12 standalone Phase 1 | Catalog chỉ đọc. Hai trạng thái hiển thị. Không có CTA đặt dịch vụ hoặc thanh toán. |
| Bản tích hợp có 003 | CTA Đặt dịch vụ chỉ ở item AVAILABLE và dẫn đến `/services/:serviceId/order`. Item UNAVAILABLE không có CTA. Không có CTA thanh toán. |
| Public API cả hai phạm vi | `GET /api/v1/services` vẫn public, projection 7 trường, chỉ đọc. Tải/reload danh mục không tạo order hoặc payment. |
| Tạo đơn 003 | Booking Service kiểm JWT, quyền đặt, ownership, booking eligibility, availability và idempotency như trước. CTA chỉ điều hướng. |

003 mở rộng hành trình từ xem catalog sang đặt dịch vụ. Tiêu chí CTA của H12 standalone tiếp tục áp dụng trong phạm vi standalone. Quy tắc dữ liệu, bảo mật, lỗi, tiền tệ, ảnh/fallback và giới hạn môi trường vẫn áp dụng cho bản tích hợp.

| Traceability | Tác động |
| --- | --- |
| H12 FR-003, AC-04 | Áp dụng CTA theo phạm vi từng milestone. |
| H12 FR-001/007 và AC-01/10/12 | Giữ quyền đọc public, dữ liệu chiếu, chỉ đọc và reload. TC-10 và TC-19 đối chiếu DB trước/sau. |
| H12 TC-04/19/20, T009–T010, T012–T013, T015 | TC-04 giữ regression standalone. TC-19 giữ guest, ảnh và reload, thêm CTA/route và DB read-only. TC-20 tiếp tục kiểm retry/fallback. |
| 003 FR-001/003/009/010, AC-01/02/03/11/12 | Liên kết đúng ID, kiểm phiên, quyền/ownership/eligibility và bảo toàn H12/H02. 003 TC-02–05/15/19 cung cấp bằng chứng. |

**Lịch sử trước thay đổi.** H12/TC-19 FAIL ở commit runtime `0a40acfc386ea006bfd4bd1da1b927c38548930d`, 43/44 PASS. Bằng chứng gốc được giữ tại commit `9b8b26613bf1a56969ea61381022538fdfa95bf6`. [Workflow 47661443113](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47661443113) · [Ma trận gốc](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/9b8b26613bf1a56969ea61381022538fdfa95bf6/specs/005-service-administration/runtime-backlog.md)
