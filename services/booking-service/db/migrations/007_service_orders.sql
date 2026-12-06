-- TEMPORARY_MIGRATION_VERSION: coordinate Booking 006/007 before shared integration.
CREATE TABLE booking.service_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES booking.bookings(id) ON DELETE RESTRICT,
  service_id uuid NOT NULL REFERENCES booking.hotel_services(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  service_name text NOT NULL CHECK (char_length(service_name) BETWEEN 1 AND 120),
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  total_amount bigint GENERATED ALWAYS AS (unit_price::bigint * quantity) STORED,
  currency text NOT NULL CHECK (currency = 'VND'),
  status text NOT NULL DEFAULT 'PLACED' CHECK (status = 'PLACED'),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT service_orders_user_key UNIQUE (user_id, idempotency_key)
);
