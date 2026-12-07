# Quickstart — Revenue Statistics

Cài dependency theo lockfile hoặc dùng bộ dependency tương ứng đã xác minh trên Windows. Từ repo BE chạy `npm run check` và `npm test`. Từ repo FE chạy `npm run test:run`, `npm run build` với VITE_USE_MOCK_API=false và 3 VITE API URLs trỏ tới service cô lập. Mở `/reports/revenue` qua tài khoản có reports.read. PostgreSQL 17 và browser thực thi trong hosted runtime lab. Dùng DB test được cấp quyền cho local integration. Khả năng so sánh đối chiếu và CSV thật yêu cầu real mode.
