# Implementation plan · 008

Node 24, PostgreSQL 17, Express, React/Vite. Booking Commerce giữ ownership. Trigger `AFTER UPDATE OF status` chỉ thực thi khi PENDING→SUCCEEDED, nằm trong transaction H02. Không sửa PaymentService, DTO, timeout hoặc state recovery. Lock order Booking → Payment → Membership → append ledger. Chỉ status update khóa Membership, không có cạnh ngược. SELECT thiếu hồ sơ không khóa khoảng trống, policy coi thành viên chưa commit là chưa tham gia. Dùng SQL bigint division và SUM numeric. Trả điểm/tổng đếm dạng string để giữ độ chính xác. Không cache balance.

Constitution I–X dùng cho phát triển nội bộ. Migration 011 không sửa lịch sử. Read API dùng authorization Membership 007 và X-Request-Id/error convention. FE thêm panel vào hai lazy route, không dùng fixture thay API. Train kiểm qua Windows local, GitHub PostgreSQL/Chromium và 61 case cũ. [Audit](baseline-audit.md) · [Data model](data-model.md) · [Contract](contracts/loyalty-http.md).
