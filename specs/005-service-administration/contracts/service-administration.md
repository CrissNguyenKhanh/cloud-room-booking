# HTTP contract · 005

| Route | Quyền | Kết quả |
| --- | --- | --- |
| GET /api/v1/services/admin | MANAGER/ADMIN | Query q, status, page (1), limit (20, max 50). `{data:[…],meta:{page,limit,total,summary:{total,available,unavailable}}}`. |
| POST /api/v1/services/admin | MANAGER/ADMIN | Strict fields name, description, price_amount, currency (VND), image_url?, availability_status? (UNAVAILABLE). `201 {data}`. |
| PATCH /api/v1/services/admin/:id | MANAGER/ADMIN | expected_version và ít nhất một field editable của POST. `200 {data}`. |

DTO giữ bảy business fields H12 và version, updated_at, updated_by. Không lộ dữ liệu không thuộc projection. URL ảnh hoặc null; không chấp nhận dấu query/fragment, user information, port tùy chỉnh hoặc host ngoài allowlist. Giá số nguyên từ 0 tới 2147483647.

Common error envelope và X-Request-Id. 400 validation; 401 invalid/missing JWT; 403 role; 404 SERVICE_NOT_FOUND; 409 SERVICE_VERSION_CONFLICT; 500 INTERNAL_ERROR. Staff dữ liệu no-store. GET public hiện tại và orders route giữ nguyên. Không có DELETE.
