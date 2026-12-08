ALTER TABLE booking.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_event_type_check,
  ADD CONSTRAINT outbox_events_event_type_check
    CHECK (event_type IN ('BOOKING_CREATED', 'BOOKING_CANCELLED', 'STAY_CHECKED_OUT'));
