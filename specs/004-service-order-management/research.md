# Research · 004

- **Role** Giữ grant Platform `ad547e6` tại boundary Commerce trong checkout chưa có helper Platform. Normalization USER sang CUSTOMER. Staff UUID dùng từ JWT, thuộc tính khách duy nhất ngoài snapshot là UUID và booking metadata. Không gọi Identity để lấy dữ liệu ngoài contract.
- **Race** Khóa booking trước order. Cùng version + conditional UPDATE xử lý stale. Audit lưu request tuple và snapshot event để replay chính xác sau các transition khác. Dùng writable CTE để update và append cùng transaction/timestamp.
- **Rules** Trước checkout chỉ yêu cầu ở CONFIRMED/IN_PROGRESS. CANCELLED từ PLACED/CONFIRMED với lý do. Terminal còn lại giữ nguyên. Phương án cho phép nhảy bước hoặc rollback state bị loại.
- **UI** Reuse ProtectedRoute, MainLayout cho staff ngoài ADMIN, table, pagination và native dialog thiết kế CloudStay. Mở rộng tập status FE 003 để replay/receipt của đơn tiến triển vẫn hợp lệ.
- **Integration** Notification event mới còn dependency constraint/validator. 008 trống trong refs hiện có và dùng tạm; giữ 006/007.
