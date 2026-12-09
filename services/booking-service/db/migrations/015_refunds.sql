-- TEMPORARY_MIGRATION_VERSION: coordinate with Platform, Booking and Operations.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'booking.payments'::regclass
      AND conname = 'payments_refund_snapshot_unique'
  ) THEN
    ALTER TABLE booking.payments
      ADD CONSTRAINT payments_refund_snapshot_unique
      UNIQUE (id, amount, currency, provider, status);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'booking.payments'::regclass
      AND conname = 'payments_refund_snapshot_unique'
      AND contype = 'u'
      AND convalidated
      AND NOT condeferrable
      AND pg_get_constraintdef(oid) =
        'UNIQUE (id, amount, currency, provider, status)'
  ) THEN
    RAISE EXCEPTION 'Unexpected payment snapshot constraint';
  END IF;
END
$$;

CREATE TABLE booking.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL UNIQUE,
  amount bigint NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  provider text NOT NULL CHECK (provider = 'MOCK'),
  status text NOT NULL CHECK (status = 'SUCCEEDED'),
  actor_id uuid NOT NULL,
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  reason text NOT NULL CHECK (reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL,
  completed_at timestamptz NOT NULL CHECK (completed_at >= created_at),
  UNIQUE (actor_id, idempotency_key),
  FOREIGN KEY (payment_id, amount, currency, provider, status)
    REFERENCES booking.payments (id, amount, currency, provider, status) ON DELETE RESTRICT
);

ALTER TABLE booking.loyalty_point_transactions
  DROP CONSTRAINT loyalty_point_transactions_transaction_type_check,
  DROP CONSTRAINT loyalty_point_transactions_points_delta_check,
  DROP CONSTRAINT loyalty_point_transactions_check,
  ADD COLUMN refund_id uuid UNIQUE REFERENCES booking.refunds (id) ON DELETE RESTRICT,
  ADD COLUMN reverses_transaction_id uuid UNIQUE
    REFERENCES booking.loyalty_point_transactions (id) ON DELETE RESTRICT,
  ADD CONSTRAINT loyalty_earn_or_full_reversal CHECK (
    (transaction_type = 'EARN' AND points_delta > 0
      AND points_delta = eligible_amount_vnd / NULLIF(earn_rate_vnd, 0)
      AND refund_id IS NULL AND reverses_transaction_id IS NULL)
    OR (transaction_type = 'REVERSAL' AND points_delta < 0
      AND refund_id IS NOT NULL AND reverses_transaction_id IS NOT NULL)
  );

CREATE FUNCTION booking.refund_has_stay(target_booking uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Operations is a separate integration branch. If stays is present, any stay blocks.
  IF to_regclass('booking.stays') IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM booking.stays s WHERE s.booking_id = target_booking);
END
$$;

CREATE FUNCTION booking.validate_loyalty_reversal()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM booking.loyalty_point_transactions e
    JOIN booking.refunds r ON r.id = NEW.refund_id AND r.payment_id = e.source_payment_id
    WHERE e.id = NEW.reverses_transaction_id AND e.transaction_type = 'EARN'
      AND NEW.source_payment_id = e.source_payment_id AND NEW.membership_id = e.membership_id
      AND NEW.points_delta = -e.points_delta AND NEW.eligible_amount_vnd = e.eligible_amount_vnd
      AND NEW.earn_rate_vnd = e.earn_rate_vnd AND NEW.policy_version = e.policy_version
      AND NEW.membership_version = e.membership_version AND NEW.created_at = r.completed_at
  ) THEN
    RAISE EXCEPTION 'Invalid Loyalty reversal source or snapshot' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER loyalty_validate_reversal
BEFORE INSERT ON booking.loyalty_point_transactions
FOR EACH ROW WHEN (NEW.transaction_type = 'REVERSAL')
EXECUTE FUNCTION booking.validate_loyalty_reversal();

CREATE FUNCTION booking.reverse_refund_earn()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  earn booking.loyalty_point_transactions%ROWTYPE;
BEGIN
  SELECT * INTO earn FROM booking.loyalty_point_transactions
    WHERE source_payment_id = NEW.payment_id AND transaction_type = 'EARN';
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Refund already locked Booking then Payment. Match the 011 membership lock.
  PERFORM 1 FROM booking.memberships WHERE id = earn.membership_id FOR NO KEY UPDATE;
  INSERT INTO booking.loyalty_point_transactions
    (membership_id, source_payment_id, transaction_type, points_delta, eligible_amount_vnd,
     earn_rate_vnd, policy_version, membership_version, created_at, refund_id, reverses_transaction_id)
  VALUES (earn.membership_id, earn.source_payment_id, 'REVERSAL', -earn.points_delta,
          earn.eligible_amount_vnd, earn.earn_rate_vnd, earn.policy_version, earn.membership_version,
          NEW.completed_at, NEW.id, earn.id);
  RETURN NEW;
END
$$;

CREATE TRIGGER refund_reverse_earn
AFTER INSERT ON booking.refunds
FOR EACH ROW EXECUTE FUNCTION booking.reverse_refund_earn();

CREATE FUNCTION booking.reject_refund_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Refund transactions are append-only' USING ERRCODE = '55000';
END
$$;

CREATE TRIGGER refund_append_only
BEFORE UPDATE OR DELETE ON booking.refunds
FOR EACH ROW EXECUTE FUNCTION booking.reject_refund_change();

CREATE FUNCTION booking.require_cancelled_refund_booking()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM booking.payments p JOIN booking.bookings b ON b.id = p.booking_id AND b.user_id = p.user_id
    WHERE p.id = NEW.payment_id AND b.status = 'CANCELLED'
  ) THEN
    RAISE EXCEPTION 'A completed refund requires a cancelled booking' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE CONSTRAINT TRIGGER refund_requires_cancelled_booking
AFTER INSERT ON booking.refunds DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION booking.require_cancelled_refund_booking();
