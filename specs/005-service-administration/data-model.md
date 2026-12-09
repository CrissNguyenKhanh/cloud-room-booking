# Data model · 005

**HotelService**: giữ UUID, name 1–120, description 1–1000, image_url nullable, price integer >=0, currency VND và status AVAILABLE/UNAVAILABLE. Không đụng FK từ service orders.

**CatalogRevision**: version bigint >=0 default 0 (legacy), updated_at timestamptz nullable và updated_by UUID nullable; chưa có FK Identity. Insert mới và PATCH ghi actor/time cùng lệnh. Bounded JS safe integer; mỗi PATCH match version cũ và tăng version trong SQL. Không đổi snapshot trong booking.service_orders, audit/history, booking/payment.

Migration 009 chỉ ALTER bảng catalog, 006–009 TEMPORARY_MIGRATION_VERSION. Mỗi PATCH dùng row lock từ UPDATE, cạnh tranh với FOR SHARE của order creation. Không truy cập booking khi edit catalog.
