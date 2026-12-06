-- TEMPORARY_MIGRATION_VERSION: coordinate before shared Booking migration rollout.
CREATE TABLE booking.loyalty_point_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES booking.memberships(id) ON DELETE RESTRICT,
  source_payment_id uuid NOT NULL REFERENCES booking.payments(id) ON DELETE RESTRICT,
  transaction_type text NOT NULL CHECK (transaction_type = 'EARN'),
  points_delta bigint NOT NULL CHECK (points_delta > 0),
  eligible_amount_vnd bigint NOT NULL CHECK (eligible_amount_vnd > 0),
  earn_rate_vnd integer NOT NULL CHECK (earn_rate_vnd > 0),
  policy_version text NOT NULL CHECK (length(policy_version) > 0),
  membership_version integer NOT NULL CHECK (membership_version >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (points_delta = eligible_amount_vnd / NULLIF(earn_rate_vnd, 0))
);

CREATE UNIQUE INDEX loyalty_earn_payment_uidx ON booking.loyalty_point_transactions (source_payment_id)
  WHERE transaction_type = 'EARN';
CREATE INDEX loyalty_membership_history_idx ON booking.loyalty_point_transactions (membership_id, created_at DESC, id DESC);

CREATE FUNCTION booking.loyalty_room_mock_v1_policy()
RETURNS TABLE (version text, earn_rate_vnd integer, effective_at timestamptz)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT 'ROOM_MOCK_V1'::text, 10000, TIMESTAMPTZ '2026-12-06 00:00:00+07'
$$;

CREATE FUNCTION booking.accrue_room_mock_points()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  policy record;
  member record;
BEGIN
  SELECT * INTO STRICT policy FROM booking.loyalty_room_mock_v1_policy();
  IF NEW.provider <> 'MOCK' OR NEW.currency <> 'VND' OR NEW.paid_at < policy.effective_at
     OR NEW.amount < policy.earn_rate_vnd OR NOT EXISTS (
       SELECT 1 FROM booking.bookings b WHERE b.id = NEW.booking_id AND b.user_id = NEW.user_id
         AND b.status = 'CONFIRMED' AND b.total_price = NEW.amount
     ) THEN
    RETURN NEW;
  END IF;

  -- H02 holds booking and payment first. Status changes only lock membership.
  -- A membership row not visible to this read is not enrolled for this earn.
  SELECT m.id, m.status, m.joined_at, m.version INTO member
    FROM booking.memberships m WHERE m.user_id = NEW.user_id FOR NO KEY UPDATE;
  IF NOT FOUND OR member.status <> 'ACTIVE' OR member.joined_at > NEW.paid_at THEN
    RETURN NEW;
  END IF;

  INSERT INTO booking.loyalty_point_transactions
    (membership_id, source_payment_id, transaction_type, points_delta,
     eligible_amount_vnd, earn_rate_vnd, policy_version, membership_version)
  VALUES (member.id, NEW.id, 'EARN', NEW.amount / policy.earn_rate_vnd,
          NEW.amount, policy.earn_rate_vnd, policy.version, member.version);
  RETURN NEW;
END
$$;

CREATE TRIGGER loyalty_accrue_on_payment_success
AFTER UPDATE OF status ON booking.payments
FOR EACH ROW WHEN (OLD.status = 'PENDING' AND NEW.status = 'SUCCEEDED')
EXECUTE FUNCTION booking.accrue_room_mock_points();

CREATE FUNCTION booking.reject_loyalty_entry_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Loyalty ledger entries are append-only' USING ERRCODE = '55000';
END
$$;

CREATE TRIGGER loyalty_entry_append_only
BEFORE UPDATE OR DELETE ON booking.loyalty_point_transactions
FOR EACH ROW EXECUTE FUNCTION booking.reject_loyalty_entry_change();
