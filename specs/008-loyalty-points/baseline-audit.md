# Targeted audit · Loyalty Points 008

**Owner** Hiền · BE `5a4d0c6f46e92b0e88b8624c6c35d358cd19606a` · FE `7bf6e806d184e936b7bc2e98d80fe5380e2ea4f5` · Runtime `27ef18776d6ac0801c60527081efa66a9105fb1a`, run 47669526886, 61/61.

| Nguồn | Kết quả |
| --- | --- |
| Constitution, roadmap và Commerce handoff | Loyalty thuộc Booking/Commerce và dùng `/api/v1/membership*`. Không tìm thấy tỷ lệ, hiệu lực hoặc policy tích điểm đã được duyệt. |
| H02 `003_payments.sql`, PaymentService.finalize và BookingRepository | Payment UUID, booking/user, amount BIGINT, currency VND, paid_at và unique active per booking. H02 khóa booking trước payment rồi dùng clock DB cho deadline. Chỉ khi UPDATE thực sự đổi PENDING sang SUCCEEDED mới đủ điều kiện xét điểm. Stale recovery chỉ ghi FAILED. |
| Billing 006 | H02 amount là snapshot tiền phòng. 006 là read-only, phí dịch vụ vẫn là nghĩa vụ chưa thu. Không dùng phí dịch vụ hoặc tổng chi phí lưu trú để ghi điểm. |
| Membership 007, `010_memberships.sql` và repository | Một user một hồ sơ, ACTIVE/INACTIVE, joined_at ổn định và version tăng. Enrollment và status UPDATE chỉ khóa Membership, không lấy khóa booking/payment. Không có bảng điểm. |
| Membership 007 HTTP/RBAC và FE | Bảo toàn projection profile. Tái sử dụng quyền own CUSTOMER/USER và ADMIN fallback, staff MANAGER/ADMIN. Route khóa phiên và hai trang Membership tải lazy. |
| Git refs và ledger 007 | Fetch refs không thấy 011 cho Booking. Bằng chứng 007 ghi migration 001–010. 006–011 tạm trước tích hợp, cùng kiểm 010→011 trên lab. |

[Constitution](../../.specify/memory/constitution.md) · [Handoff](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/team/HIEN-COMMERCE-HANDOFF.md) · [Module boundaries](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/MODULE-BOUNDARIES.md) · [RBAC](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/ROLE-PERMISSION-MATRIX.md) · [Payment 001](../001-h02-payment-mock/contracts/payment-http.md) · [Billing 006](../006-billing-integration/contracts/billing-http.md) · [Membership 007](../007-membership-profile/contracts/membership-http.md)
