-- 002: CloudStay 2.0 RBAC (6 account roles), User Profile, Session Versioning, Audit Logs, and System Settings.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'identity'
      AND t.relname = 'users'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE identity.users DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

UPDATE identity.users
SET role = 'CUSTOMER',
    updated_at = now()
WHERE UPPER(role) = 'USER';

ALTER TABLE identity.users
  ALTER COLUMN role SET DEFAULT 'CUSTOMER';

ALTER TABLE identity.users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('CUSTOMER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT', 'MANAGER', 'ADMIN'));

ALTER TABLE identity.users
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS preferred_language text NOT NULL DEFAULT 'vi',
  ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS password_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'identity' AND t.relname = 'users' AND c.conname = 'users_preferred_language_check'
  ) THEN
    ALTER TABLE identity.users
      ADD CONSTRAINT users_preferred_language_check CHECK (preferred_language IN ('vi', 'en'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'identity' AND t.relname = 'users' AND c.conname = 'users_session_version_check'
  ) THEN
    ALTER TABLE identity.users
      ADD CONSTRAINT users_session_version_check CHECK (session_version >= 1);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS users_role_status_created_idx
  ON identity.users (role, status, created_at DESC);

CREATE INDEX IF NOT EXISTS users_created_at_idx
  ON identity.users (created_at DESC);

CREATE TABLE IF NOT EXISTS identity.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  request_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_idx
  ON identity.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_action_created_idx
  ON identity.audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_actor_created_idx
  ON identity.audit_logs (actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS identity.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  is_public boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO identity.system_settings (key, value, is_public, description)
VALUES
  ('system_name', '"CloudStay"'::jsonb, true, 'Tên hiển thị của nền tảng'),
  ('hotel_name', '"CloudStay Hotel"'::jsonb, true, 'Tên khách sạn'),
  ('contact_hotline', '"+84 28 3822 0000"'::jsonb, true, 'Hotline hỗ trợ khách hàng'),
  ('contact_email', '"concierge@cloudstay.vn"'::jsonb, true, 'Email liên hệ chính thức'),
  ('hotel_address', '"TP. Hồ Chí Minh, Việt Nam"'::jsonb, true, 'Địa chỉ khách sạn'),
  ('default_language', '"vi"'::jsonb, true, 'Ngôn ngữ mặc định của hệ thống'),
  ('timezone', '"Asia/Ho_Chi_Minh"'::jsonb, true, 'Múi giờ vận hành chuẩn'),
  ('default_check_in_time', '"14:00"'::jsonb, true, 'Giờ nhận phòng tiêu chuẩn'),
  ('default_check_out_time', '"12:00"'::jsonb, true, 'Giờ trả phòng tiêu chuẩn'),
  ('support_hours', '"24/7"'::jsonb, true, 'Khung giờ hỗ trợ khách hàng'),
  ('public_policies', '{"cancellation_notice_hours":24,"currency":"VND"}'::jsonb, true, 'Thông tin chính sách hiển thị cơ bản')
ON CONFLICT (key) DO NOTHING;
