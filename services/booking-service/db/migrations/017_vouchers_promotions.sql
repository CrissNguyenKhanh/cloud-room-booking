-- TEMPORARY_MIGRATION_VERSION: coordinate 006+ with Booking, Platform and Operations.
CREATE TABLE booking.promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 800),
  discount_type text NOT NULL CHECK (discount_type IN ('PERCENT_BPS', 'FIXED_VND')),
  discount_value bigint NOT NULL CHECK (discount_value > 0 AND discount_value <= 9007199254740991),
  max_discount bigint CHECK (max_discount > 0 AND max_discount <= 9007199254740991),
  min_amount bigint NOT NULL CHECK (min_amount >= 0 AND min_amount <= 9007199254740991),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  active boolean NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('PUBLIC', 'PRIVATE')),
  requires_membership boolean NOT NULL,
  minimum_tier text CONSTRAINT promotions_membership_tier_check CHECK (minimum_tier IS NULL OR
    (minimum_tier IN ('STANDARD','SILVER','GOLD','PLATINUM') AND requires_membership)),
  usage_limit integer CHECK (usage_limit BETWEEN 1 AND 1000000),
  per_user_limit integer CHECK (per_user_limit BETWEEN 1 AND 1000000),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  updated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (discount_type <> 'PERCENT_BPS' OR discount_value <= 10000)
);

CREATE TABLE booking.vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promotion_id uuid NOT NULL REFERENCES booking.promotions(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  active boolean NOT NULL,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  updated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, promotion_id)
);

ALTER TABLE booking.bookings
  ADD COLUMN promotion_id uuid REFERENCES booking.promotions(id) ON DELETE RESTRICT,
  ADD COLUMN voucher_id uuid,
  ADD COLUMN pricing_snapshot jsonb,
  ADD CONSTRAINT bookings_voucher_promotion_fk FOREIGN KEY (voucher_id, promotion_id)
    REFERENCES booking.vouchers(id, promotion_id) ON DELETE RESTRICT,
  ADD CONSTRAINT bookings_discount_snapshot_check CHECK (
    (promotion_id IS NULL AND voucher_id IS NULL AND pricing_snapshot IS NULL)
    OR (promotion_id IS NOT NULL AND pricing_snapshot IS NOT NULL AND total_price > 0 AND COALESCE(
      jsonb_typeof(pricing_snapshot) = 'object'
      AND pricing_snapshot->>'currency' = 'VND'
      AND (pricing_snapshot->>'promotion_id')::uuid = promotion_id
      AND (pricing_snapshot->>'voucher_id')::uuid IS NOT DISTINCT FROM voucher_id
      AND (pricing_snapshot->>'original_amount')::numeric = price_per_night::numeric * nights
      AND (pricing_snapshot->>'discount_amount')::numeric > 0
      AND (pricing_snapshot->>'final_amount')::numeric = total_price
      AND (pricing_snapshot->>'original_amount')::numeric - (pricing_snapshot->>'discount_amount')::numeric = total_price,
      false))
  );

CREATE INDEX bookings_promotion_usage_idx ON booking.bookings(promotion_id, user_id)
  WHERE promotion_id IS NOT NULL;
CREATE INDEX bookings_voucher_usage_idx ON booking.bookings(voucher_id) WHERE voucher_id IS NOT NULL;

CREATE FUNCTION booking.retain_discount_snapshot()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  room_transfer_allowed boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.promotion_id IS NOT NULL THEN
      RAISE EXCEPTION 'Discount bookings retain their redemption' USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  IF (OLD.promotion_id IS NOT NULL OR NEW.promotion_id IS NOT NULL) THEN
    IF ROW(NEW.promotion_id, NEW.voucher_id, NEW.pricing_snapshot, NEW.total_price, NEW.price_per_night,
           NEW.nights, NEW.user_id, NEW.check_in_date, NEW.check_out_date)
       IS DISTINCT FROM
       ROW(OLD.promotion_id, OLD.voucher_id, OLD.pricing_snapshot, OLD.total_price, OLD.price_per_night,
           OLD.nights, OLD.user_id, OLD.check_in_date, OLD.check_out_date)
    THEN
      RAISE EXCEPTION 'Discount booking pricing is immutable' USING ERRCODE = '55000';
    END IF;

    IF NEW.room_id IS DISTINCT FROM OLD.room_id THEN
      room_transfer_allowed :=
        COALESCE(current_setting('cloudstay.room_transfer_booking', true) = NEW.id::text, false)
        AND COALESCE(current_setting('cloudstay.room_transfer_target', true) = NEW.room_id::text, false)
        AND to_regclass('booking.stays') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM booking.stays s
          WHERE s.booking_id = NEW.id AND s.status = 'CHECKED_IN' AND s.room_id = OLD.room_id
        )
        AND EXISTS (
          SELECT 1 FROM booking.rooms source JOIN booking.rooms target
            ON source.room_type = target.room_type
          WHERE source.id = OLD.room_id AND target.id = NEW.room_id
        );
      IF NOT room_transfer_allowed THEN
        RAISE EXCEPTION 'Discount booking pricing is immutable' USING ERRCODE = '55000';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER bookings_retain_discount BEFORE UPDATE OR DELETE ON booking.bookings
FOR EACH ROW EXECUTE FUNCTION booking.retain_discount_snapshot();

CREATE FUNCTION booking.check_discount_at_commit()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  decision_at timestamptz := clock_timestamp();
BEGIN
  -- The booking writer holds Promotion, Voucher and (when required) Membership.
  IF NOT EXISTS (
    SELECT 1 FROM booking.promotions p LEFT JOIN booking.vouchers v ON v.id = NEW.voucher_id
    WHERE p.id = NEW.promotion_id AND p.active AND decision_at >= p.starts_at AND decision_at < p.ends_at
      AND ((NEW.voucher_id IS NULL AND p.visibility = 'PUBLIC') OR v.active)
  ) THEN
    RAISE EXCEPTION 'Discount no longer available at booking commit'
      USING ERRCODE = '23514', CONSTRAINT = 'booking_discount_window';
  END IF;
  RETURN NEW;
END
$$;

CREATE CONSTRAINT TRIGGER bookings_discount_window AFTER INSERT ON booking.bookings
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.promotion_id IS NOT NULL)
EXECUTE FUNCTION booking.check_discount_at_commit();
