# Gate 3 · H12 Service Catalog

**Phạm vi** Booking Service, schema `booking` và frontend `/services` trên BE `c2a1e93`, FE `e2bcef0`. **Implementation** Hoàn tất cục bộ. **Runtime acceptance** `BLOCKED_ENVIRONMENT`. H12-D01–D03 giữ `APPROVED_BY_HIEN` trong phạm vi phát triển nội bộ.

## Hợp đồng và dữ liệu

| Phần | Kết quả review và bằng chứng |
| --- | --- |
| Module và route | Ba thành phần repository/service/controller trong `src/modules/commerce/`. `GET /api/v1/services` công khai, giữ bảy trường DTO và hai trạng thái. Fake HTTP kiểm empty, lỗi `500 INTERNAL_ERROR` có request ID, projection và các method ghi không được dispatch. Overlay `ad547e6` chạy cùng route public. |
| Dữ liệu và migration | `booking.hotel_services` dùng UUID, text có trim/length, ảnh nullable, PostgreSQL `integer` từ 0 tới 2.147.483.647, currency VND và hai trạng thái. Giá 0 và int32 max biểu diễn chính xác trong JS. Query chỉ đọc, thứ tự `name ASC, id ASC`. Harness có case trùng tên khác UUID và chỉ opt-in. |
| Quyền với ảnh và dữ liệu | Hai lớp BE/FE chỉ dùng host HTTPS công khai được owner cho phép; query ký số, userinfo và host ngoài danh sách rơi về `null`/placeholder. Fixture tổng hợp chỉ nạp trên lab đã cấp. Công bố dữ liệu và host thật thuộc phạm vi owner xác nhận. |
| FE và phạm vi | Navigation công khai, layout CloudStay, loading/empty/error/retry, bỏ response sau unmount, hiển thị giá VND và nhãn trạng thái. Không có CTA đặt, quản trị, thanh toán hay phụ phí. Mock/offline báo lỗi tải, catalog chỉ lấy qua Booking origin. |

## Findings và sửa lỗi trên cây tích hợp

| Mức | Finding | Sửa và xác minh |
| --- | --- | --- |
| HIGH | DTO trước review chuyển nguyên URL ảnh từ DB. Allowlist FE chặn tải ảnh nhưng không bảo vệ nội dung response public. | Booking Service lọc theo `SERVICE_CATALOG_IMAGE_HOSTS`, loại query chữ ký, host ngoài danh sách, userinfo và port tùy chỉnh. HTTP test kiểm trả `null` cho URL bị từ chối và vẫn trả ảnh được duyệt. |
| MEDIUM | SQL `btrim(text)` mặc định bỏ dấu cách, nên tab hoặc newline đầu/cuối có thể lệch kiểm tra FE. | Migration tạm kiểm ký tự whitespace ở hai đầu. Harness bổ sung case tab/newline; xác nhận bằng PostgreSQL thật còn chờ lab. |
| LOW | Nhãn availability khác câu chữ AC-04. | Dùng “Đang khả dụng” và “Tạm không khả dụng”. Component/page test kiểm cả hai nhãn. |

## Độ bao phủ FR, AC và test

Giữ **8 FR, 13 AC, 15 tasks, 22 case**. Kết quả thực thi ghi ở [Phase 1 integration review](../phase1/integration-review.md). [Task và traceability](tasks.md) · [Ma trận test](test-matrix.md)

| AC | Bằng chứng cục bộ | Phần cần runtime |
| --- | --- | --- |
| AC-01, AC-03–AC-05, AC-08–AC-09 | Route/navigation, trạng thái, giá 0/dương, ảnh lỗi/thiếu và loading đã kiểm bằng Vitest. Edge Headless kiểm layout và bàn phím ở 360/1280 px với HTTP giả lập. | Browser real mode đối chiếu catalog, nguồn ảnh và dữ liệu DB được duyệt. |
| AC-06, AC-07, AC-10–AC-11, AC-13 | Fake HTTP/adapter/component kiểm empty, lỗi, retry, markup dạng văn bản, URL bị từ chối, thiếu quyền ghi và dữ liệu sai. | Đối chiếu empty, read-only và image lỗi/host đã duyệt trong lab thật. |
| AC-02, AC-12 | DTO bảy trường, giá, ảnh, trạng thái, một GET mỗi lượt và ORDER BY bằng kiểm tra query. | Cần fixture PostgreSQL, sort trùng tên, cập nhật/reload và kiểm chứng row DB thật. |

**Migration** `006_hotel_services.sql` là `TEMPORARY_MIGRATION_VERSION`. Đã quét 27 refs hiện có và không thấy 006 đã commit trong Booking. Runner dùng tên đầy đủ nên phải kiểm lại tiền tố và ledger trước khi nhóm tích hợp chung.

Các case TC-10, TC-15–TC-20 và TC-22 chờ runtime. TC-09 là kiểm tra giao diện bằng browser; trạng thái kiểm cục bộ và giới hạn được ghi riêng ở [integration review](../phase1/integration-review.md). [Runbook](../phase1/runtime-verification-runbook.md)
