# Promotions/Vouchers HTTP contract · 012

| Method & route | Quyền |
| --- | --- |
| GET /api/v1/promotions | Public, page/limit. Chỉ PUBLIC đang hiệu lực. |
| POST /api/v1/promotions/quote | Customer/USER/ADMIN own JWT. Body room_id, check_in_date, check_out_date, guests, một voucher_code hoặc promotion_id. |
| GET /api/v1/promotions/manage | MANAGER/ADMIN, q/status/page/limit, metrics và usage. |
| POST /api/v1/promotions/manage | MANAGER/ADMIN, tạo rule. |
| PATCH /api/v1/promotions/manage/:id | MANAGER/ADMIN, full rule + expected_version. |
| GET/POST /api/v1/vouchers/manage | MANAGER/ADMIN, list hoặc tạo mã. |
| PATCH /api/v1/vouchers/manage/:id | MANAGER/ADMIN, code, active + expected_version. |

POST /api/v1/bookings nhận tùy chọn price_confirmation, voucher_code hoặc promotion_id; chọn ưu đãi bắt buộc token quote. Error PRICE_CHANGED 409 khi không còn đúng quote. Legacy POST shape cũ. Booking có ưu đãi trả pricing. Billing thêm pricing breakdown trong room khi có ưu đãi. Strict/no-store/error envelope/X-Request-Id, currency VND, giá quote dạng chuỗi chính xác. Quote không giữ lượt. Không route tạo redemption trực tiếp.
