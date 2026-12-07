# Findings và remediation

| ID / mức | Quan sát và tác động | Owner | Xử lý, evidence và trạng thái |
| --- | --- | --- | --- |
| INT-F01 HIGH | Đối chiếu route Operations 61d4720: có stay model và truy vấn Calendar, thiếu writer check-in/checkout. Chưa có đường HTTP để chứng minh hai phía của race refund/check-in. | Nam + Hiền | TC-02 kiểm stay có thật, khóa Booking khi stay commit trước và refund bị từ chối. Đề xuất writer khóa cùng Booking row, đọc lại status/refund rồi quyết định check-in. Thêm test hai thứ tự khi writer có contract. **BLOCKED_EXTERNAL_CONTRACT**. |
| INT-F02 HIGH | Đối chiếu ledger theo tên và SQL Media/Foundation: nâng cấp thẳng DB Operations/shared có thể chạy lại DDL. Không có ledger shared để chứng minh đường nâng cấp. | Thạch + Nam + Khánh | 014/TC-01 kiểm clean, từ Commerce, từ Platform, rerun. Migration 015 là tạm và lab-only. **MIGRATION_COORDINATION_REQUIRED**. |
| INT-F03 HIGH | Kiểm hợp đồng session ở Booking: JWT đã được xác thực cần đối chiếu live sau khóa tài khoản, đổi role và bump version. | Hiền + Khánh | Booking candidate kiểm Identity trước handler tại server entry point, từ chối phiên cũ và giữ lỗi dịch vụ ngoài khi Identity unavailable. 014/TC-03 xác minh đường Booking. **REMEDIATED_IN_CANDIDATE**. |
| INT-F04 MEDIUM | Đối chiếu Checkout và Billing: COMPLETED ghi nhận khoản phải thu, chưa có settlement payment. Chứng từ phòng chỉ dựa trên payment hoặc refund. | Nam + Hiền | TC-02 kiểm số phí sau stay CHECKED_OUT vẫn chưa thu. Không tạo payment giả. **CONTRACT_PENDING**. |
| INT-F05 MEDIUM | Chưa có quyền staging để xác minh Render/Pages/Neon chung. | Thạch + Khánh | Docker Compose cô lập có kiểm riêng. Có runbook staging và rollback. **CLOUD_VERIFICATION_PENDING**. |
| INT-F06 LOW | Vite main chunk vẫn quá ngưỡng 500 kB. Candidate còn thêm UI Operations. | Hiền + Nam | Tách route đơn dịch vụ, không đổi ngưỡng. Báo số build riêng cho mỗi tree. |
| INT-F07 LOW | Hợp nhất App FE sinh import LoadingState trùng và trùng ý đồ điều hướng Header. | Hiền + Nam | Gỡ import trùng, giữ role-aware menu cho hai module. Full Vitest, build và Chromium. |
| INT-F08 MEDIUM | Đối chiếu module boundaries và Commerce handoff thấy hai namespace Revenue khác nhau. | Khánh + Hiền | Candidate dùng shared reports.read đối với URL Commerce 013, không nhân bản API. **PROPOSED** cho đồng bộ tài liệu nhóm. |

| INT-F09 HIGH | Rà `notification-service/src/middleware/auth.js` và WebSocket source cho thấy xác thực dùng JWT/expiry và role claim. Chưa có bằng chứng kiểm phiên sống đồng bộ với Identity trong runtime. Việc khóa hoặc đổi quyền cần chính sách nhất quán across-service. | Khánh | Giữ source Notification của Platform. Chốt hợp đồng revocation cho REST và WebSocket rồi kiểm bằng tài khoản lab; tiêu chí delivery TC-05 là độc lập. **PLATFORM_SESSION_REVIEW_REQUIRED**. |

Không mở rộng các endpoint thuộc Operations hoặc Platform để đóng finding thuộc owner khác.
