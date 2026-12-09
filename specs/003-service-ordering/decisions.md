# Decision register · 003 Service Ordering

| ID | Quyết định | Trạng thái |
| --- | --- | --- |
| SO-D01 | Dùng hai SHA Phase 1, nhánh tách riêng, cho phép triển khai cục bộ và giữ Booking Service/Commerce. | `APPROVED_BY_HIEN` trong phạm vi phát triển nội bộ theo chỉ thị Milestone 003. |
| SO-D02 | Availability, CONFIRMED trước ngày checkout theo giờ khách sạn, số lượng 1–10, một item/đơn, chỉ PLACED và đọc xác nhận own. | `PROPOSED` cho tích hợp nhóm. Dùng mặc định có thể đảo ngược trên nhánh này. |
| SO-D03 | Dùng permission services.order_own tại boundary Commerce theo matrix ad547e6. Đọc/ghi áp ownership và JWT. Thay delegate cục bộ bằng helper Platform khi tích hợp chính thức. | `PROPOSED` cho tích hợp nhóm. |
| SO-D04 | Dùng số tạm 007 sau 006; chọn số và ledger chính thức với các owner schema khi tích hợp. | `PROPOSED` · `TEMPORARY_MIGRATION_VERSION`. |
