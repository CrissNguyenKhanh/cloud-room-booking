-- TEMPORARY_MIGRATION_VERSION: coordinate with Booking, Commerce and Operations.
CREATE SEQUENCE booking.invoice_number_seq AS bigint;

CREATE TABLE booking.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE DEFAULT ('CS-MOCK-' || nextval('booking.invoice_number_seq')),
  document_type text NOT NULL CHECK (document_type IN ('ROOM_PAYMENT', 'REFUND_ADJUSTMENT')),
  payment_id uuid NOT NULL REFERENCES booking.payments(id) ON DELETE RESTRICT,
  refund_id uuid UNIQUE REFERENCES booking.refunds(id) ON DELETE RESTRICT,
  reference_id uuid UNIQUE REFERENCES booking.invoices(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL REFERENCES booking.bookings(id) ON DELETE RESTRICT,
  booking_code text NOT NULL,
  check_in_date date NOT NULL,
  check_out_date date NOT NULL CHECK (check_out_date > check_in_date),
  amount bigint NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  transaction_at timestamptz NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (issued_at >= transaction_at),
  issued_by uuid NOT NULL,
  CHECK (
    (document_type = 'ROOM_PAYMENT' AND refund_id IS NULL AND reference_id IS NULL) OR
    (document_type = 'REFUND_ADJUSTMENT' AND refund_id IS NOT NULL AND reference_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX invoices_original_payment_uidx ON booking.invoices(payment_id)
  WHERE document_type = 'ROOM_PAYMENT';
CREATE INDEX invoices_payment_issued_idx ON booking.invoices(payment_id, issued_at DESC, id DESC);

CREATE FUNCTION booking.validate_invoice_source()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.document_type = 'ROOM_PAYMENT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM booking.payments p JOIN booking.bookings b ON b.id = p.booking_id AND b.user_id = p.user_id
      WHERE p.id = NEW.payment_id AND p.amount = NEW.amount AND p.currency = NEW.currency
        AND p.provider = 'MOCK' AND p.status = 'SUCCEEDED' AND p.paid_at = NEW.transaction_at
        AND b.id = NEW.booking_id AND b.booking_code = NEW.booking_code
        AND b.check_in_date = NEW.check_in_date AND b.check_out_date = NEW.check_out_date
    ) THEN
      RAISE EXCEPTION 'Invoice must match its paid room transaction' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM booking.invoices i JOIN booking.refunds r ON r.payment_id = i.payment_id
      WHERE i.id = NEW.reference_id AND i.document_type = 'ROOM_PAYMENT'
        AND i.payment_id = NEW.payment_id AND r.id = NEW.refund_id AND r.status = 'SUCCEEDED'
        AND r.currency = NEW.currency AND i.currency = NEW.currency AND r.amount = NEW.amount
        AND i.amount = NEW.amount AND r.completed_at = NEW.transaction_at AND r.actor_id = NEW.issued_by
        AND i.booking_id = NEW.booking_id AND i.booking_code = NEW.booking_code
        AND i.check_in_date = NEW.check_in_date AND i.check_out_date = NEW.check_out_date
    ) THEN
      RAISE EXCEPTION 'Invoice adjustment must match its refund and original' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER invoice_validator BEFORE INSERT ON booking.invoices
FOR EACH ROW EXECUTE FUNCTION booking.validate_invoice_source();

CREATE FUNCTION booking.add_invoice_adjustment()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Both HTTP writers already hold Booking then Payment. This runs in that transaction.
  INSERT INTO booking.invoices
    (document_type, payment_id, refund_id, reference_id, booking_id, booking_code,
     check_in_date, check_out_date, amount, currency, transaction_at, issued_by)
  SELECT 'REFUND_ADJUSTMENT', i.payment_id, r.id, i.id, i.booking_id, i.booking_code,
    i.check_in_date, i.check_out_date, r.amount, r.currency, r.completed_at, r.actor_id
  FROM booking.invoices i JOIN booking.refunds r ON r.payment_id = i.payment_id
  WHERE i.payment_id = NEW.payment_id AND i.document_type = 'ROOM_PAYMENT'
  ON CONFLICT (refund_id) DO NOTHING;
  RETURN NEW;
END
$$;

CREATE TRIGGER invoice_adjust_on_refund AFTER INSERT ON booking.refunds
FOR EACH ROW EXECUTE FUNCTION booking.add_invoice_adjustment();

CREATE TRIGGER invoice_adjust_on_historical_issue AFTER INSERT ON booking.invoices
FOR EACH ROW WHEN (NEW.document_type = 'ROOM_PAYMENT')
EXECUTE FUNCTION booking.add_invoice_adjustment();

CREATE FUNCTION booking.reject_invoice_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Invoice documents are append-only' USING ERRCODE = '55000';
END
$$;

CREATE TRIGGER invoice_append_only BEFORE UPDATE OR DELETE ON booking.invoices
FOR EACH ROW EXECUTE FUNCTION booking.reject_invoice_change();
