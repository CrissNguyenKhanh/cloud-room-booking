# Data model · 007

Booking migration `010_memberships.sql` tạm, tạo `booking.memberships`. UUID id mặc định do PostgreSQL sinh. `user_id` UUID unique và không có FK cross-schema. `membership_code` generated từ toàn bộ UUID thành viên theo dạng CS- cộng 32 ký tự hex in hoa, UNIQUE. Status ACTIVE hoặc INACTIVE. `joined_at` ổn định, `updated_at` đổi khi đổi trạng thái, version integer tăng từ 0.

Enrollment dùng INSERT có unique arbitration theo user. Khi insert thua vì cùng user, câu SELECT tiếp theo lấy row committed ở READ COMMITTED. PATCH CAS trên `user_id + version` và chỉ cho state khác. Không có transaction đi qua network. Identity xác minh trước khi ghi. Staff list dùng một snapshot SQL cho data/count, order theo joined_at DESC rồi id DESC. GET chỉ SELECT và response private no-store.
