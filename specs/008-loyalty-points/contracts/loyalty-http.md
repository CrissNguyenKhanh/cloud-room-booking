# HTTP contract · Loyalty Points

| Route GET | Quyền |
| --- | --- |
| `/api/v1/membership/me/loyalty` | CUSTOMER, legacy USER và ADMIN fallback xem hồ sơ của chính mình. `200 {data:null}` khi chưa có Membership. |
| `/api/v1/membership/manage/:id/loyalty` | MANAGER/ADMIN, id là Membership UUID. `404 MEMBERSHIP_NOT_FOUND` khi không có. |

Query `page` mặc định 1, từ 1 đến 2147483647. `limit` mặc định 20, từ 1 đến 50. Trả `{data:{balance,total_earned,policy,transactions,meta}}`. Balance, total_earned, meta.total và points_delta là chuỗi thập phân chuẩn, chính xác đến số nguyên. Policy có version, earn_rate_vnd, effective_at ISO. Transactions gồm id, transaction_type EARN, points_delta, created_at. History là tiền phòng MOCK và sắp created_at DESC, id DESC. Meta có page, limit, total. Cache-Control no-store, shared error envelope và X-Request-Id. Jwt/role/UUID validation từ Membership. Không có route mutation hoặc thông tin provider, idempotency key, user khác hay thanh toán chi tiết.
