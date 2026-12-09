# API contract đề xuất — H12 Service Catalog

**Trạng thái** `PROPOSED` · **Service dự kiến** Booking Service · **Phụ thuộc** H12-D01, H12-D02, H12-D03

## Public read endpoint

| Method | Path | Access | Hành vi |
| --- | --- | --- | --- |
| `GET` | `/api/v1/services` | Public theo đề xuất, không yêu cầu JWT hoặc `X-Service-Key` | Đọc danh mục khách được phép xem, gồm `AVAILABLE` và `UNAVAILABLE`, theo `name ASC, id ASC`. |

H12 có một list endpoint, không nhận body và không định nghĩa filter hoặc phân trang. Trang `/services` gọi Booking API origin qua HTTP adapter hiện có. Khi có ảnh, dùng URL trong item và không gọi room-media endpoint cho từng thẻ.

## Response thành công

HTTP `200`. Danh mục rỗng trả `{ "data": [] }`. Ví dụ dưới đây dùng fixture minh họa.

```json
{
  "data": [
    {
      "id": "6e1ffcda-aa3a-47b4-8611-c794b340dc32",
      "name": "Dịch vụ kiểm thử",
      "image_url": "https://assets.example.com/h12/sample.webp",
      "description": "Mô tả dùng để đối chiếu HTTP contract.",
      "price_amount": 120000,
      "currency": "VND",
      "availability_status": "AVAILABLE"
    }
  ]
}
```

| Field | Type | Ràng buộc công khai |
| --- | --- | --- |
| `id` | UUID string | ID ổn định của dịch vụ. |
| `name` | string | Văn bản không rỗng, đề xuất tối đa 120 ký tự. |
| `image_url` | string hoặc `null` | URL HTTPS công khai được duyệt. `null` biểu thị chưa có ảnh. FE dùng placeholder khi thiếu, hỏng hoặc không đúng policy nguồn. |
| `description` | string | Văn bản không rỗng, đề xuất tối đa 1.000 ký tự. |
| `price_amount` | JSON integer | 0–2.147.483.647 VND nguyên. `0` là dữ liệu hợp lệ. |
| `currency` | string | `VND` trong Phase 1. |
| `availability_status` | string | `AVAILABLE` hoặc `UNAVAILABLE`. Cả hai được trả nếu thuộc danh mục công khai đã duyệt. |

## Lỗi và tương thích

- Booking middleware tiếp tục xử lý `X-Request-Id` và trả lỗi dạng `{ "error": { "code": "…", "message": "…" }, "request_id": "…" }`. Khi đọc DB thất bại, chuẩn hóa lỗi H12 thành `500 INTERNAL_ERROR` qua shared error handler để giữ lỗi driver trong log backend. `200` chỉ biểu thị đọc thành công, kể cả danh mục rỗng.
- FE phân biệt timeout/network, HTTP error, response sai schema và danh mục rỗng hợp lệ. Lỗi tải có retry do người dùng chọn. Giá sai không được chuyển thành `0`, trạng thái lạ không được hiện thành `AVAILABLE`.
- Chỉ projection công khai trong bảng trên. Envelope không đưa field quản trị, dữ liệu user, DB URL hay key. Không có write method, route `:id`, private API hoặc event cho H12. Các endpoint Booking hiện tại giữ nguyên.

Nguồn đối chiếu pattern hiện tại: [Booking route công khai](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882/services/booking-service/src/routes/index.js#L19), [response list](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882/services/booking-service/src/controllers/booking-controller.js#L113) và [shared error handler](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882/services/booking-service/src/middleware/error-handler.js#L1).
