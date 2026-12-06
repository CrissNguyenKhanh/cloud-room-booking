-- TEMPORARY_MIGRATION_VERSION: coordinate with Booking and Operations before shared integration.
CREATE TABLE booking.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  membership_code text GENERATED ALWAYS AS ('CS-' || upper(replace(id::text, '-', ''))) STORED UNIQUE,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  joined_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  CHECK (updated_at >= joined_at)
);

CREATE INDEX memberships_joined_at_id_idx ON booking.memberships (joined_at DESC, id DESC);
