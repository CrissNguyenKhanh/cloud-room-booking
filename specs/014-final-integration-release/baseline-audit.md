# Integration Baseline Audit

## Refs đối chiếu

Fetch lại ngày 07/12/2026. BE main `73fdfa2128e2a5d696bfdf1c699ab2bb841fbe33`, FE main `e2bcef09fb94e73d77b3ff556c238b67f9de8b8a`. Commerce 013 BE `ceec4cc` (41 ahead, 0 behind), FE `fa2242b` (19 ahead, 0 behind), runtime `10130cf` ([run 47778716113](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47778716113)).

| Module | Owner | Ref/SHA | Merge base với 013 | Dependency / overlap | Mismatch / migration | Quyết định |
| --- | --- | --- | --- | --- | --- | --- |
| Platform, Identity, Notification | Khánh | feat/platform-rbac-admin / ad547e6d26e602120cb97d99b0c26deeafa26037 | c2a1e93 | Auth, sessions, Booking create + env | Identity 002, Notification 003 thêm; Revenue /manager trong tài liệu cũ | Merge thử candidate, quyền chung giữ matrix |
| Operations BE | Nam | feat/nam-ops-calendar / 61d47204540456a1e14285854295b823873c2af7 | 6195bdd | Chứa d126bdb Foundation và 3bbe609 Room Map; 8 route Operations, Booking row/stays | Booking 003/004, thiếu write check-in/out | Merge Calendar duy nhất; SQL Operations số tạm 015 cho lab |
| Operations FE | Nam | feat/nam-ops-calendar / 33ca552e2097e19005585defa78ffed6ae3bead0 | e2bcef0 | Chứa 4a89cc7 và 96fa5dc; App, AuthContext, Header, guard | Header xung đột, LoadingState trùng từ auto-merge | Giữ cả điều hướng, bỏ import trùng, test bundle |
| Booking / Payment / Media | Thạch / Hiền | e49f53a, cdc6e66, 472e83f | e49f53a / cdc6e66 / 6195bdd | Hotel/payment hiện có trong Commerce; nhánh 472e83f có Media cũ và là ancestor Operations | DDL media 003 tương đương 004 Commerce | Không merge Media cũ riêng |
| Review | Thạch | feature/booking-service/review / 3f6c490 | 73fdfa2 | Booking controller/repo/service, routes và review | Nhánh có review migration 003; Commerce sở hữu phiên bản đã tích hợp 005 | Giữ phiên bản đã thử nghiệm ở Commerce |
| Notification service | Khánh | c548b29, 89e04c0, 4c450d8 | Các commit tương ứng đã là ancestor | Admin notification, websocket và event khách sạn | Platform 003 bổ sung index | Kiểm delivery trên source candidate |
| Platform FE | Khánh | FE main e2bcef0 | e2bcef0 | Admin layout, AuthContext, HTTP session | AuthContext nhận role viết thường; route Admin riêng | Giữ layout Platform 013, kiểm quyền với Identity candidate |
| Commerce | Hiền | BE ceec4cc / FE fa2242b | baseline | Module Booking Service và FE | 9 nhóm permission, 001–014 migrations theo lịch sử | Giữ phạm vi và 107 tiêu chí cũ |

## Xung đột và cách xử lý

- Platform merge giữ `bookingCreateSchema` và pricing quote, truyền session version, hợp nhất hai nhóm biến lab. Giữ nguyên source Platform Identity/Notification.
- Operations merge gắn OperationsRepository, OperationsService, OperationsController và 8 route với cùng tập role của Nam qua `requireAnyRole`. Giữ phiên bản Booking/media/payment/review mới hơn và bộ test dài hơn trên đường source xung đột. Giữ lockfile đã kiểm, Operations chưa cần tính năng dotenv mới. Các service vẫn build độc lập.
- Frontend giữ cả menu Operations và Commerce, bỏ import LoadingState trùng, giữ route guard tách Platform Admin.
- Source branch của các owner không bị sửa. Các merge commit giữ parent từ Platform/Operations. [Module boundaries Platform](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/MODULE-BOUNDARIES.md)
