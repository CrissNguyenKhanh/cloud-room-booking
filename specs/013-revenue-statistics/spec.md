# Feature Specification — Revenue Statistics

**Branch** `codex/013-revenue-statistics` · **Owner** Hiền · **Workflow** Spec Kit 1.4.4 + Hybrid SDD · **Updated** 07/12/2026

## User scenarios and testing

- **US1 (P1)** Nhân viên có reports.read xem tiền thu, hoàn và thực thu MOCK trong kỳ, đối chiếu ngày/tháng và kỳ trước.
- **US2 (P1)** Quản lý đối chiếu cohort giá booking, ưu đãi và phí phát sinh chưa thu độc lập với dòng tiền.
- **US3 (P2)** Quản lý tải CSV đúng số đang xem và dùng dashboard ở máy tính hoặc điện thoại.

## Requirements and acceptance

### FR-01 — Dòng tiền phòng

Thu: Payment MOCK/VND SUCCEEDED theo paid_at. Hoàn: Refund MOCK/VND SUCCEEDED theo completed_at. Thực thu = thu − hoàn, có thể âm.

- **AC-01a** Payment thành công từ booking hủy và payment có refund vẫn vào kỳ thu; PENDING/FAILED bị loại.
- **AC-01b** Refund từ payment ở kỳ khác xuất hiện ở kỳ hoàn; refund-only cho net âm.

### FR-02 — Định giá booking

Cohort theo created_at, kể cả CANCELLED. Booking legacy dùng total_price và giảm 0. Booking có ưu đãi dùng snapshot và total_price.

- **AC-02a** Giá trước ưu đãi − giảm = giá sau ưu đãi; payment dùng số tiền đã chốt và chỉ cộng một lần.
- **AC-02b** Chứng từ, điều chỉnh và loyalty không làm thay đổi tiền thu hoặc hoàn.

### FR-03 — Dịch vụ chưa thu

Thống kê COMPLETED theo status_changed_at của chuyển trạng thái cuối, tách khỏi dòng tiền phòng.

- **AC-03a** Nhiều đơn dịch vụ cùng booking chỉ góp vào tổng dịch vụ, không nhân dòng tiền.
- **AC-03b** Đơn còn tiến hành hoặc đã hủy không được tính.

### FR-04 — Khoảng thời gian

Nhận ngày ISO lịch Việt Nam, [from,to), tối đa 366 ngày, day/month, lịch Asia/Ho_Chi_Minh. FE có 4 preset và khoảng tùy chọn.

- **AC-04a** Biên đầu/ngày cuối UTC+7, ngày không hợp lệ, range đảo chiều/quá dài và khóa lạ được kiểm.
- **AC-04b** Kỳ rỗng và tháng lẻ được điền 0, theo thứ tự và cắt đúng giới hạn.

### FR-05 — So sánh

Kỳ liền trước có cùng số ngày lịch. Tính thay đổi net theo trị tuyệt đối net trước; trả null nếu bằng 0.

- **AC-05a** Preset tháng hiện tại từ đầu tháng tới hết hôm nay, kỳ trước có cùng số ngày.
- **AC-05b** Kỳ trước 0 hiển thị trạng thái không tính được phần trăm.

### FR-06 — Toàn vẹn và hiệu năng

Một câu SELECT PostgreSQL cho summary, series và kỳ trước. SUM numeric, API chuỗi thập phân, phép tính số nguyên chính xác.

- **AC-06a** VND vượt MAX_SAFE_INTEGER đối chiếu chính xác, kể cả CSV và tooltip; trung bình làm tròn nửa lên tới 1 VND.
- **AC-06b** Giữ hành vi chỉ đọc, kiểm EXPLAIN ANALYZE trên dữ liệu synthetic có kích thước ghi rõ.

### FR-07 — API và phân quyền

GET /api/v1/reports/revenue, reports.read chỉ MANAGER và ADMIN fallback, X-Request-Id và no-store trên mọi phản hồi route.

- **AC-07a** Guest 401, vai trò còn lại 403, hợp đồng lỗi chung và không đưa dữ liệu định danh vào báo cáo.
- **AC-07b** Namespace manager không được mở alias và GET không sửa dữ liệu.

### FR-08 — Dashboard

Trang lazy /reports/revenue độc lập, dùng MainLayout, lọc ngày, biểu đồ thu/hoàn, bảng kỳ, hai nhóm booking/dịch vụ.

- **AC-08a** ADMIN mở từ điều hướng Commerce; layout 360/1280, không cuộn ngang toàn trang.
- **AC-08b** Loading, empty, lỗi PostgreSQL thật và thử lại; real mode dùng API thật.

### FR-09 — CSV

Xuất CSV UTF-8 BOM trực tiếp từ report đang hiển thị. Dữ liệu giới hạn trong aggregate đã lọc.

- **AC-09a** CSV chứa đúng kỳ, đầy đủ số VND dạng chữ số, số âm giữ dấu − dưới dạng ASCII; kiểm chống formula injection.
- **AC-09b** Không xuất PII, dùng tiêu đề cột cố định và không tải thêm dữ liệu khi xuất.

## Edge cases

Hủy sau khi thu, refund khác kỳ, refund-only, kỳ so sánh bằng 0, tháng nhuận hoặc cắt giữa tháng, khoảng không có dữ liệu, số tiền lớn và lỗi tạm thời khi đọc PostgreSQL. CSV chỉ xuất giá trị kiểm tra được và giữ dấu âm.

## Scope

Một báo cáo read-only của Booking Service và dashboard Commerce. Thước đo thành công là đối chứng từng nguồn và nghiệm thu trong lab. Kế toán, lợi nhuận, thuế, gateway thật, settlement, forecasting, data warehouse và dashboard Platform nằm ngoài phạm vi.

## Clarifications

Xem [decision record](change-record.md). Nhóm cần xác nhận contract namespace, wiring shared permission khi tích hợp, và semantics settlement sau milestone.
