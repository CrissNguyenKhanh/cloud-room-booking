# Contract HTTP triển khai — H12 Service Catalog

**Trạng thái** `DRAFT` · **Nguồn wire contract** [API contract Gate 1](../api-contract.md)

| Boundary | Invariant triển khai và kiểm thử |
| --- | --- |
| Method/path | Một `GET /api/v1/services` trên Booking API origin, public theo H12-D02, không yêu cầu JWT hoặc internal service key. Không có request body hoặc query contract cho filter/pagination. Method ghi không được đăng ký. |
| `200` | `{ "data": [...] }`. `data` là array và có thể rỗng. Mỗi item gồm `id` UUID, `name` và `description` văn bản, `image_url` HTTPS công khai hoặc `null`, `price_amount` integer 0–2147483647, `currency: "VND"`, `availability_status: "AVAILABLE"` hoặc `"UNAVAILABLE"`. |
| Order và visibility | `name ASC, id ASC` trên cùng DB/fixture. Cả `AVAILABLE` và `UNAVAILABLE` xuất hiện nếu là item đã duyệt công bố. Status hiển thị bằng nhãn chữ và trang không có CTA đặt. |
| Lỗi | Lỗi đọc DB qua boundary H12 trả `500 INTERNAL_ERROR` và shared `{error:{code,message},request_id}`. `X-Request-Id` được echo hoặc sinh theo middleware tại route. Không đưa lỗi driver ra JSON. Lỗi mạng/timeout hoặc response body sai là error state có retry, phân biệt với `{data:[]}`. |
| Mapping FE | Validate envelope và các field nghiệp vụ trước mapping camelCase và định dạng. Không biến thiếu/sai giá thành `0`, hoặc enum lạ thành `AVAILABLE`. Nếu ảnh null, không an toàn hoặc không tải được thì dùng placeholder. Hiển thị text thuần. |
| Ranh giới | Không thay đổi route H02, auth chung hoặc Outbox. Không dùng `services.order_own`, `services.manage` hay `payments.*` làm điều kiện đọc public. Các quyền đó có phạm vi khác trong Platform/RBAC. |

Nguồn [API conventions](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/API-CONVENTIONS.md#L5) · [Role matrix](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/ROLE-PERMISSION-MATRIX.md#L42) · [Test matrix](../test-matrix.md).
