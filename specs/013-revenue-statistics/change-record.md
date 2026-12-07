# Clarify — Decision record

| ID | Quyết định | Phạm vi |
| --- | --- | --- |
| REV-D01 | `/api/v1/reports/revenue` theo Commerce handoff và đề xuất Technical Reviewer. Một endpoint, thẳng vào Booking Service. | `INTERNAL_DEVELOPMENT_DECISION` theo đề xuất Technical Reviewer. Đồng bộ module boundaries khi nhóm tích hợp vẫn `PROPOSED`. |
| REV-D02 | API nhận ngày lịch [from,to) tại Asia/Ho_Chi_Minh. 366 ngày. Preset 7/30 gồm hôm nay. Tháng hiện tại là đầu tháng tới hết hôm nay. Kỳ trước cùng số ngày liền kề. Biến động net trên trị tuyệt đối của kỳ trước, null khi 0. | Quy ước phát triển nội bộ. |
| REV-D03 | Giữ bốn nguồn tách riêng. Service COMPLETED dùng status_changed_at, không suy diễn settlement. Chứng từ và loyalty tách khỏi cash. | Theo yêu cầu và audit schema. Contract settlement giữ `PROPOSED`. |
| REV-D04 | CSV phía client từ payload đã lọc, gồm cột kỳ, chỉ số cash, booking và dịch vụ. UTF-8 BOM. Giá trị VND là số nguyên chính xác; dùng import cột Text trong Excel khi cần số trên 15 chữ số. | Quy ước MVP nội bộ. |
| REV-D05 | PostgreSQL SELECT một statement, đối chứng EXPLAIN trước khi quyết định index. `reports.read` có guard tương thích với role contract tại baseline. | Kiểm thử nội bộ; tích hợp Platform middleware và provisioning giữ `PROPOSED`. |
