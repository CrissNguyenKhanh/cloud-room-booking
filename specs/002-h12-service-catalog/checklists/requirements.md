# Requirements checklist — H12 Service Catalog

**Ngày** 06/12/2026 · **Trạng thái** `DRAFT` · **Gate 1** `NOT READY`

Dấu `[x]` ghi nhận nội dung đặc tả đã được đối chiếu. Kết quả test triển khai và runtime được thu sau khi mở các Gate tương ứng.

## Nội dung

- [x] Phạm vi H12 giới hạn ở danh mục read-only và nêu các tính năng ngoài phạm vi.
- [x] Có user story theo hành trình, với điều kiện kiểm tra độc lập.
- [x] Danh mục bao phủ tên, ảnh/fallback, mô tả, giá, currency và khả dụng.
- [x] Loading, empty, error/retry và dữ liệu sai được phân biệt bằng AC.
- [x] Responsive, keyboard/focus, nhãn chữ và design system có tiêu chí riêng.

## Contract và bằng chứng

- [x] FR-001–FR-008 được ánh xạ tới AC-01–AC-13.
- [x] Public projection, error envelope, request ID, giá 0, status lạ và dữ liệu FE offline được mô tả.
- [x] Baseline có dẫn nguồn code, nhận diện phần dùng lại và phân biệt `MISSING` với `UNVERIFIED`.
- [x] Có data model đủ cho read-only, service/schema sở hữu và quy ước migration versioned.
- [x] Phân biệt unit/local với browser/PostgreSQL test được cấp và xác minh Docker/cloud.

## Quyết định chờ phê duyệt

- [ ] H12-D01 xác nhận Booking Service, owner, SHA triển khai và phối hợp migration.
- [ ] H12-D02 xác nhận public access, route, VND và hiển thị dịch vụ tạm ngưng.
- [ ] H12-D03 xác nhận owner nội dung, nguồn ảnh và cách cấp fixture test.

Tham chiếu [spec](../spec.md), [contract](../api-contract.md), [baseline audit](../baseline-audit.md) và [decision register](../gate-1-decisions.md).
