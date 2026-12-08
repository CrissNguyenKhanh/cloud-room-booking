-- 003: K13/K14 Customer Support Center (Tickets, Messages, Category/History)
--      and K17 Basic FAQ & Website Policy Content CMS.

CREATE TABLE IF NOT EXISTS identity.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN ('BOOKING', 'PAYMENT', 'ACCOUNT', 'SERVICE', 'COMPLAINT', 'OTHER')),
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  booking_code text,
  subject text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  resolution_note text,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_tickets_customer_created_idx
  ON identity.support_tickets (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS support_tickets_status_created_idx
  ON identity.support_tickets (status, created_at DESC);

CREATE INDEX IF NOT EXISTS support_tickets_category_status_idx
  ON identity.support_tickets (category, status, created_at DESC);

CREATE INDEX IF NOT EXISTS support_tickets_assigned_status_idx
  ON identity.support_tickets (assigned_to, status, created_at DESC);

CREATE TABLE IF NOT EXISTS identity.support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES identity.support_tickets(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  sender_role text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_created_idx
  ON identity.support_ticket_messages (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS identity.support_ticket_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES identity.support_tickets(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  from_status text,
  to_status text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_ticket_history_ticket_created_idx
  ON identity.support_ticket_history (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS identity.faqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'GENERAL' CHECK (category IN ('BOOKING', 'PAYMENT', 'CHECKIN', 'POLICY', 'ACCOUNT', 'GENERAL')),
  question text NOT NULL,
  answer text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS faqs_published_sort_idx
  ON identity.faqs (is_published, sort_order ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS identity.website_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  content_type text NOT NULL DEFAULT 'POLICY' CHECK (content_type IN ('POLICY', 'GUIDE')),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  body text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS website_contents_published_sort_idx
  ON identity.website_contents (is_published, sort_order ASC, created_at ASC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM identity.faqs) THEN
    INSERT INTO identity.faqs (category, question, answer, sort_order, is_published)
    VALUES
      ('BOOKING', 'Làm thế nào để đặt phòng trên CloudStay?', 'Bạn có thể chọn ngày nhận phòng, ngày trả phòng và số khách tại trang chủ hoặc mục Phòng, sau đó chọn hạng phòng phù hợp và xác nhận đặt phòng sau khi đăng nhập.', 1, true),
      ('BOOKING', 'Tôi có thể hủy đặt phòng trước khi nhận phòng không?', 'Bạn có thể hủy đặt phòng chưa thanh toán trực tiếp trong mục Đơn của tôi trước mốc thời gian quy định của khách sạn. Với đơn đã thanh toán hoặc quá hạn hủy, vui lòng gửi yêu cầu hỗ trợ để nhân viên kiểm tra.', 2, true),
      ('CHECKIN', 'Giờ nhận phòng và trả phòng tiêu chuẩn là khi nào?', 'Giờ nhận phòng tiêu chuẩn tại CloudStay Hotel là từ 14:00 và giờ trả phòng trước 12:00. Vui lòng mang theo giấy tờ tùy thân hợp lệ khi làm thủ tục tại quầy lễ tân.', 3, true),
      ('PAYMENT', 'CloudStay hỗ trợ những phương thức thanh toán nào?', 'Hiện tại hệ thống hỗ trợ thanh toán trực tuyến theo luồng thanh toán chuẩn của CloudStay và đối soát hóa đơn ngay trên chi tiết đơn đặt phòng.', 4, true),
      ('ACCOUNT', 'Tôi muốn đổi mật khẩu hoặc cập nhật thông tin liên hệ ở đâu?', 'Sau khi đăng nhập, bạn vào Hồ sơ cá nhân (/account) để cập nhật họ tên, số điện thoại, Avatar URL hoặc vào mục Bảo mật (/account/security) để đổi mật khẩu.', 5, true),
      ('POLICY', 'Khi có sự cố hoặc khiếu nại về dịch vụ thì liên hệ như thế nào?', 'Bạn có thể tạo yêu cầu hỗ trợ hoặc khiếu nại ngay trong Trung tâm hỗ trợ (/account/support) để đội ngũ CSKH tiếp nhận, phản hồi và theo dõi trạng thái xử lý.', 6, true);
  END IF;
END $$;

INSERT INTO identity.website_contents (slug, content_type, title, summary, body, sort_order, is_published)
VALUES
  (
    'checkin-checkout-policy',
    'POLICY',
    'Chính sách nhận phòng & trả phòng',
    'Quy định khung giờ tiêu chuẩn và giấy tờ cần thiết khi làm thủ tục lưu trú.',
    'Giờ nhận phòng tiêu chuẩn bắt đầu từ 14:00 và giờ trả phòng trước 12:00 trưa theo múi giờ Việt Nam (Asia/Ho_Chi_Minh). Khách lưu trú vui lòng xuất trình CMND/CCCD hoặc Hộ chiếu bản gốc khi nhận phòng. Yêu cầu nhận phòng sớm hoặc trả phòng muộn phụ thuộc vào tình trạng phòng thực tế tại quầy lễ tân.',
    1,
    true
  ),
  (
    'cancellation-policy',
    'POLICY',
    'Chính sách hủy phòng & thay đổi lịch lưu trú',
    'Hướng dẫn điều kiện hủy phòng miễn phí và hỗ trợ xử lý các trường hợp phát sinh.',
    'Đơn đặt phòng đủ điều kiện hủy tự động có thể thao tác trực tiếp tại trang Đơn của tôi trước hạn báo hủy mặc định (24 giờ trước thời điểm nhận phòng). Đối với đơn đã hoàn tất thanh toán hoặc cần điều chỉnh đặc biệt, khách hàng vui lòng tạo phiếu hỗ trợ kèm mã đặt phòng để bộ phận Support kiểm tra và phản hồi.',
    2,
    true
  ),
  (
    'house-rules',
    'POLICY',
    'Nội quy lưu trú & an toàn khách sạn',
    'Cam kết không gian yên tĩnh, an toàn và thân thiện cho toàn bộ khách lưu trú.',
    'CloudStay hướng đến không gian nghỉ dưỡng yên tĩnh và văn minh. Không hút thuốc trong phòng kín, tuân thủ quy định phòng cháy chữa cháy, giữ gìn tài sản chung và tôn trọng sự riêng tư của các phòng lân cận sau 22:00.',
    3,
    true
  ),
  (
    'privacy-policy',
    'POLICY',
    'Chính sách bảo mật thông tin tài khoản',
    'Cách CloudStay bảo vệ dữ liệu cá nhân và phiên đăng nhập của khách hàng.',
    'Thông tin tài khoản, lịch sử đặt phòng và yêu cầu hỗ trợ của bạn được kiểm soát truy cập theo vai trò và chỉ hiển thị cho chủ sở hữu cùng bộ phận được phân quyền xử lý. Khi bạn thay đổi mật khẩu, các phiên đăng nhập cũ sẽ tự động bị thu hồi để bảo vệ tài khoản.',
    4,
    true
  )
ON CONFLICT (slug) DO NOTHING;
