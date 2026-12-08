CREATE TABLE IF NOT EXISTS booking.maintenance_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES booking.rooms(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED')),
  block_start_date date,
  block_end_date date,
  reported_by text NOT NULL,
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (block_end_date IS NULL OR block_start_date IS NULL OR block_end_date > block_start_date)
);

CREATE INDEX IF NOT EXISTS maintenance_requests_room_status_idx
  ON booking.maintenance_requests (room_id, status);

CREATE INDEX IF NOT EXISTS maintenance_requests_block_dates_idx
  ON booking.maintenance_requests (room_id, block_start_date, block_end_date)
  WHERE status IN ('OPEN', 'IN_PROGRESS') AND block_start_date IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking.stay_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stay_id uuid NOT NULL REFERENCES booking.stays(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES booking.bookings(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES booking.rooms(id),
  user_id text NOT NULL,
  category text NOT NULL CHECK (category IN ('AMENITIES', 'CLEANING', 'MAINTENANCE', 'LATE_CHECKOUT', 'OTHER')),
  title text NOT NULL,
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  handled_by text,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stay_requests_booking_created_idx
  ON booking.stay_requests (booking_id, created_at DESC);

CREATE INDEX IF NOT EXISTS stay_requests_status_category_room_idx
  ON booking.stay_requests (status, category, room_id);

CREATE TABLE IF NOT EXISTS booking.operation_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  room_id uuid,
  summary text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS operation_logs_created_idx
  ON booking.operation_logs (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS operation_logs_entity_idx
  ON booking.operation_logs (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS operation_logs_room_idx
  ON booking.operation_logs (room_id, created_at DESC);
