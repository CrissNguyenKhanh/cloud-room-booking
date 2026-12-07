# Migration reconciliation map — isolated candidate

| Service | Nguồn | Nội dung | Candidate | Shared |
| --- | --- | --- | --- | --- |
| Booking | Commerce/Platform 001–002, Operations 001–002 | Schema nền và thay mô hình slot sang lưu trú; 002 có DELETE lịch sử | Blob 001/002 của Operations giống Commerce. Giữ bản Commerce, dùng ledger cũ cho nhánh upgrade phù hợp | Không chạy lại 002 trên dữ liệu đang dùng |
| Booking | Commerce 003_payments.sql | Payments, constraints MOCK/VND, unique payment active | Giữ nguyên | Xác minh ledger |
| Booking | Operations 003_room_media.sql, Commerce 004_room_media.sql | Cùng DDL, index và constraints; khác số trong comment, CRLF và EOF | Dùng duy nhất 004 đã có trong Commerce | DB Operations có tên 003 cần bước chuyển được duyệt trước khi chạy |
| Booking | Operations 004_operations_foundation.sql | Stays, room operation statuses, housekeeping tasks | 015_operations_foundation_lab.sql, giữ nội dung DDL, thêm comment provenance | MIGRATION_COORDINATION_REQUIRED |
| Booking | Commerce 005_reviews.sql | Reviews; remote Review cũ dùng prefix 003 | Giữ nguyên 005 | Kiểm ledger theo môi trường |
| Booking | Commerce 006–014 | Catalog → Orders → order management → catalog admin → membership → loyalty → refunds → invoices → promotions | Giữ byte 013; 006–014 vẫn tạm về tích hợp chung | Điều phối version theo từng owner |
| Identity | Platform 002_rbac_profile_session.sql | Legacy USER → CUSTOMER, session version, profile, audit, settings | Sau 001 | Kiểm backup, ledger và nhánh staging |
| Notification | Platform 003_notification_indexes.sql | Index query notification | Sau 001 và 002 | Kiểm ledger |

Runner sắp tên .sql theo chữ và dùng toàn bộ tên tệp làm khóa `schema_migrations.version`. Migration và ghi ledger vào một transaction. Ledger không có checksum. Hai số giống nhau vẫn là hai khóa khác nếu tên khác nhau. Candidate bảo toàn SQL đã áp dụng theo các đường sạch/Commerce/Platform, không cập nhật ledger thủ công. Chưa có dữ liệu về ledger DB chung.

Upgrade từ Operations gốc cần xác minh ledger thực tế và thiết kế phương án tương thích với Media 003/004 và Foundation 004/015. Không chạy thẳng candidate lên DB Operations gốc. Nhóm có thể chọn mapping đã được review và thử nghiệm trên snapshot cô lập trước khi quyết định cách rollout.
