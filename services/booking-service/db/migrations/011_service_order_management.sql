-- TEMPORARY_MIGRATION_VERSION: coordinate Booking 006/007/008 before shared integration.
ALTER TABLE booking.service_orders
  DROP CONSTRAINT service_orders_status_check,
  ADD COLUMN version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  ADD COLUMN status_changed_at timestamptz,
  ADD CONSTRAINT service_orders_lifecycle_check CHECK (
    (status = 'PLACED' AND version = 0 AND status_changed_at IS NULL)
    OR (status IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') AND version > 0 AND status_changed_at IS NOT NULL)
  );

CREATE TABLE booking.service_order_transitions (
  order_id uuid NOT NULL REFERENCES booking.service_orders(id) ON DELETE RESTRICT,
  from_status text NOT NULL,
  to_status text NOT NULL,
  from_version integer NOT NULL CHECK (from_version >= 0),
  actor_user_id uuid NOT NULL,
  reason text,
  changed_at timestamptz NOT NULL,
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  PRIMARY KEY (order_id, from_version),
  UNIQUE (order_id, idempotency_key),
  CHECK ((from_status = 'PLACED' AND to_status IN ('CONFIRMED', 'CANCELLED'))
    OR (from_status = 'CONFIRMED' AND to_status IN ('IN_PROGRESS', 'CANCELLED'))
    OR (from_status = 'IN_PROGRESS' AND to_status = 'COMPLETED')),
  CHECK ((to_status = 'CANCELLED' AND reason IS NOT NULL AND char_length(btrim(reason)) BETWEEN 3 AND 300)
    OR (to_status <> 'CANCELLED' AND reason IS NULL))
);

CREATE INDEX service_orders_owner_created_idx ON booking.service_orders (user_id, created_at DESC, id DESC);
