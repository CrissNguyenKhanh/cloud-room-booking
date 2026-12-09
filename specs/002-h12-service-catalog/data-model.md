# Data model — H12 Service Catalog

**Trạng thái** `DRAFT` · **Schema change dự kiến** Một bảng thuộc Booking Service · **Số migration** Chờ H12-D01 và phối hợp với Nam/Thạch

## HotelService · `booking.hotel_services`

| Trường vật lý | Kiểu và constraint | Public API |
| --- | --- | --- |
| `HotelService.id` | `uuid PRIMARY KEY`, ID ổn định, UUID fixture được gán rõ. | `id` |
| `HotelService.name` | `text NOT NULL`, trim, 1–120 ký tự. | `name` |
| `HotelService.description` | `text NOT NULL`, trim, 1–1.000 ký tự, plain text. | `description` |
| `HotelService.image_url` | `text` nullable. Chuẩn hóa chuỗi rỗng thành `null`. SQL giữ quy tắc nonblank khi có giá trị và prefix HTTPS. Validator tại entry point fixture kiểm URL HTTPS, host đã duyệt và không có userinfo. | `image_url` string/null |
| `HotelService.price` | `integer NOT NULL`, `CHECK (price >= 0)`. VND nguyên từ `0` đến `2147483647`, biểu diễn chính xác trong JS Number. | `price_amount` JSON integer |
| `HotelService.currency` | `text NOT NULL`, `CHECK (currency = 'VND')`. | `currency` |
| `HotelService.status` | `text NOT NULL`, CHECK chỉ `AVAILABLE`/`UNAVAILABLE`. | `availability_status` |

Tên giá/trạng thái trong đặc tả Gate 1 là tên logic và wire. Ánh xạ cột `price`/`status` tại boundary giữ đúng `price_amount`/`availability_status` cho FE. Validate kiểu và miền trước khi định dạng VND. SQL bảo vệ bất biến dữ liệu. Host ảnh lấy từ quyết định H12-D03, giữ ở lớp validation thay vì nhúng policy cấu hình thay đổi vào migration. FE dùng placeholder nếu ảnh thất bại hoặc payload ảnh không an toàn.

Bảng chỉ chứa dịch vụ đã duyệt công bố. Đọc tất cả hai trạng thái, sắp xếp `name ASC, id ASC`. Hai dịch vụ được phép trùng tên và dùng UUID khác nhau. Không có liên kết bắt buộc tới room, booking hoặc user. Không có bảng đơn, billing hay event.

## Migration và fixture

- File migration tại `services/booking-service/db/migrations/` với số đã được phối hợp, ở chuỗi Booking `006+` theo baseline hiện thấy. Runner sắp xếp theo tên file và theo dõi **tên đầy đủ**. Kiểm trùng tiền tố cùng schema trước khi triển khai và không sửa migration đã áp dụng.
- **Clean** kiểm ledger toàn bộ migration của baseline đã duyệt cộng H12. **Upgrade** so sánh trên PostgreSQL test đã có Booking 001–005 và fixture room/booking/payment. Chỉ áp dụng H12 mới cho Booking, bảo toàn row cũ và rerun skip. Các schema khác dùng ledger baseline tương ứng.
- Fixture test chạy bằng lệnh operator của Booking, sau opt-in và đối chiếu endpoint, database, role và quyền test. Dùng UUID cố định và `ON CONFLICT (id) DO UPDATE` ở đúng tập UUID fixture trong một transaction. Chạy hai lần giữ count/ID, không xóa row khác hoặc nạp vào production. Case empty chạy trước seed hoặc trên đích test sạch riêng.

Tham chiếu [contract HTTP](contracts/service-catalog-http.md) · [research migration](research.md) · [quy trình test](quickstart.md).
