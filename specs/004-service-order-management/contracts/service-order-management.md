# HTTP contract · 004

| Route | Quyền | Kết quả |
| --- | --- | --- |
| GET `/api/v1/services/orders` | services.order_own | Own collection. `status?, page=1, limit=20 max 50`. |
| GET `/api/v1/services/orders/:id` | services.order_own | Receipt 003 với trạng thái hiện hành; không có audit/customer metadata. |
| GET `/api/v1/services/orders/manage` | services.manage | Staff collection. Thêm `q` UUID đơn hoặc một phần booking code, `from/to` ngày tạo local bao gồm hai đầu; status/page/limit như own. |
| GET `/api/v1/services/orders/manage/:id` | services.manage | Staff detail, `booking_code,user_id,booking_status,check_in_date,check_out_date,version,status_changed_at,allowed_transitions,history` và snapshot 003. |
| POST `/api/v1/services/orders/manage/:id/transitions` | services.manage | `Idempotency-Key` 8–128 alphabet 003. Strict `{status,expected_version,reason?}`; reason chỉ khi CANCELLED. 201 event mới; 200 replay event với `Idempotency-Replayed: true`. |

Collection `{data:[],meta:{page,limit,total}}`, detail/event `{data}`. Event fields `order_id,from_status,to_status,from_version,actor_user_id,reason,changed_at`. Trạng thái mới có version from_version+1. Staff list trả snapshot + booking code/owner UUID/version. Key nội bộ không thuộc projection. Date strict YYYY-MM-DD theo Asia/Ho_Chi_Minh. DESC created_at, id. Envelope/x-request-id hiện có. 400 input, 401 JWT, 403 role, 404 missing/nonowner, 409 stale version, invalid transition, booking eligibility hoặc mismatch key, 500 lỗi bất ngờ. POST 003 giữ receipt lúc tạo `PLACED` cả khi replay sau khi đơn đã tiến triển. GET trả trạng thái hiện tại.
