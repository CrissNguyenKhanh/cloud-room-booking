# HTTP contract · Membership Profile 007

| Method & path | Policy | Kết quả |
| --- | --- | --- |
| GET `/api/v1/membership/me` | CUSTOMER/legacy USER và ADMIN đọc own | 200 `{data: profile or null}` |
| POST `/api/v1/membership/me/enrollment` | CUSTOMER/legacy USER, xác minh Identity live | Body trống hoặc `{}`. 201 nếu tạo mới, 200 nếu đã tồn tại, giữ trạng thái hiện tại. |
| PATCH `/api/v1/membership/me/status` | CUSTOMER/legacy USER, xác minh Identity live | Strict `{status:"ACTIVE" or "INACTIVE",expected_version:integer}`. 200 kết quả, 404 chưa tham gia, 409 stale version hoặc không có chuyển trạng thái. |
| GET `/api/v1/membership/manage` | MANAGER hoặc ADMIN | `q` tiền tố mã 1–35, `status` enum, `page` mặc định 1, `limit` mặc định 20, max 50, page max 10000. 200 `{data:[],meta:{page,limit,total}}`. |
| GET `/api/v1/membership/manage/:id` | MANAGER hoặc ADMIN | 200 chi tiết cùng projection. 404 khi không có. |

Profile `{id, membership_code, status, joined_at, updated_at, version}`, thời gian ISO UTC. JWT hết hạn hoặc thiếu trả 401. Role bị chặn 403. Invalid input 400. Identity không khả dụng 503. Trả envelope và `X-Request-Id` hiện hành. Tất cả route Membership dùng `Cache-Control: no-store`. Không trả email, tên, số điện thoại, password, UUID Identity, điểm, tier hay quyền lợi.

Khi response mutation mơ hồ, reload GET trước thao tác tiếp. POST retry không đổi trạng thái. PATCH cùng version sau lần commit được từ chối 409 để tránh áp dụng intent cũ lên dữ liệu mới.
