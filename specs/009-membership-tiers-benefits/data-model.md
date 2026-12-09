# Data model · 009

Không có migration hoặc cột mới. Membership status từ booking.memberships. Loyalty ledger append-only, points_delta BIGINT, EARN dương. SUM numeric của EARN là qualifying_points. API tách giá trị này với sum balance và lifetime earned. Refunds có thể bổ sung qualifying reversal vào aggregate, không sửa ledger cũ. Tier và progress là projection từ qualifying và TIER_INTERNAL_V1. Không có cache, tier table, upgrade history hoặc cron.

| Quyền lợi | Phân loại |
| --- | --- |
| Thẻ thành viên và theo dõi điểm | AVAILABLE, tính năng self-service đang có |
| Ưu đãi theo hạng | DEPENDENCY, Promotions |
| Voucher theo hạng | DEPENDENCY, Vouchers |
| Hỗ trợ yêu cầu trả phòng muộn | DEPENDENCY, Hotel Operations |
| Hướng dẫn chuẩn bị kỳ nghỉ theo hạng | PLANNED |

Catalog nối quyền lợi theo hạng. ACTIVE chỉ mở eligibility của quyền lợi AVAILABLE. Các mục DEPENDENCY/PLANNED chỉ mô tả kế hoạch và chưa áp dụng vào giao dịch.
