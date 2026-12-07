# Quickstart — Revenue Statistics

Cài dependency theo lockfile hoặc dùng bộ dependency tương ứng đã xác minh trên Windows. Từ repo BE chạy `npm run check` và `npm test`. Từ repo FE chạy `npm run test:run`, `npm run build` với VITE_USE_MOCK_API=false và 3 VITE API URLs trỏ tới service cô lập. Mở `/reports/revenue` qua tài khoản có reports.read. PostgreSQL 17 và browser thực thi trong hosted runtime lab. Dùng DB test được cấp quyền cho local integration. Khả năng so sánh đối chiếu và CSV thật yêu cầu real mode.

Trong khu vực khách sạn, mở menu tài khoản và chọn **Thực thu MOCK**. Bộ lọc dùng ngày kết thúc bao gồm cả ngày, API nhận đầu ngày tiếp theo làm biên loại trừ. Dòng kỳ báo cáo cho biết khoảng đang hiển thị theo dd/MM/yyyy. Khi đối chiếu tiền VND dài hơn 15 chữ số trong Excel, dùng chức năng Import CSV với các cột tiền ở dạng Text.
