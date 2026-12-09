# HTTP contract · 009

| GET | Quyền |
| --- | --- |
| `/api/v1/membership/me/loyalty?include_tier=true` | CUSTOMER/USER và ADMIN fallback, theo JWT subject. Trả null nếu chưa tham gia. |
| `/api/v1/membership/manage/:id/loyalty?include_tier=true` | MANAGER/ADMIN, id là Membership UUID. 404 nếu không có. |

Giữ page, limit, cache no-store, error envelope và X-Request-Id. Chỉ query literal true bật extension. Với opt-in, `data.tier` gồm `policy_version, membership_eligible, qualifying_points, current_tier, current_threshold, next_tier, next_threshold, remaining_points, progress_bps, benefits, catalog`. Điểm/ngưỡng là chuỗi thập phân không âm. Progress basis points 0–10000, floor theo khoảng từ current threshold tới next threshold. Max có next_tier và next_threshold null, remaining_points "0", progress_bps 10000.

Catalog gồm `code,label,threshold,benefits`. Benefit có `code,label,status,dependency`. Status AVAILABLE, PLANNED hoặc DEPENDENCY. Dependency null hoặc mã module. Bỏ opt-in thì giữ nguyên shape 008. Không có endpoint ghi điểm hoặc tier.
