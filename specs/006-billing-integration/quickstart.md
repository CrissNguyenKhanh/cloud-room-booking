# Quickstart · 006

Trên Windows, dùng Node.js 24, npm và dependencies theo lockfile. BE chạy `npm run check` và `npm test`. FE chạy `npm run test:run -- --maxWorkers=2` và `npm run build` với ba URL test hợp lệ và `VITE_USE_MOCK_API=false` cho build real mode. Unit/HTTP test không kết nối cơ sở dữ liệu.

Lab GitHub Actions trên nhánh `test/commerce-runtime-verification` dùng PostgreSQL 17 tạm và dữ liệu tổng hợp. Workflow kiểm đúng FE SHA, chạy lại 44 case cũ và các case 006. Xác minh trực tiếp phép đọc trong transaction cạnh tranh cùng browser. Không cần Docker hoặc PostgreSQL trên máy Hiền.
