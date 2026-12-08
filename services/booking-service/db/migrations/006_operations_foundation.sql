CREATE TABLE IF NOT EXISTS booking.stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES booking.bookings(id),
  room_id uuid NOT NULL REFERENCES booking.rooms(id),
  status text NOT NULL CHECK (status IN ('CHECKED_IN', 'CHECKED_OUT')),
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  checked_out_at timestamptz,
  checked_in_by text NOT NULL,
  checked_out_by text,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'CHECKED_IN' AND checked_out_at IS NULL) OR (status = 'CHECKED_OUT' AND checked_out_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS stays_one_active_booking_uidx
  ON booking.stays (booking_id)
  WHERE status = 'CHECKED_IN';

CREATE UNIQUE INDEX IF NOT EXISTS stays_one_active_room_uidx
  ON booking.stays (room_id)
  WHERE status = 'CHECKED_IN';

CREATE INDEX IF NOT EXISTS stays_status_idx
  ON booking.stays (status, checked_in_at);

CREATE TABLE IF NOT EXISTS booking.room_operation_statuses (
  room_id uuid PRIMARY KEY REFERENCES booking.rooms(id) ON DELETE CASCADE,
  housekeeping_status text NOT NULL DEFAULT 'DIRTY' CHECK (housekeeping_status IN ('CLEAN', 'DIRTY', 'CLEANING', 'INSPECTED')),
  maintenance_status text NOT NULL DEFAULT 'NONE' CHECK (maintenance_status IN ('NONE', 'NEEDED', 'IN_PROGRESS')),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS booking.housekeeping_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES booking.rooms(id),
  stay_id uuid REFERENCES booking.stays(id) ON DELETE SET NULL,
  assigned_to text,
  task_type text NOT NULL CHECK (task_type IN ('CHECKOUT_CLEAN', 'STAY_OVER', 'DEEP_CLEAN', 'INSPECTION')),
  priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  notes text NOT NULL DEFAULT '',
  due_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS housekeeping_tasks_status_due_idx
  ON booking.housekeeping_tasks (status, due_at);

CREATE INDEX IF NOT EXISTS housekeeping_tasks_assigned_idx
  ON booking.housekeeping_tasks (assigned_to, status);
