-- TEMPORARY_MIGRATION_VERSION: coordinate Booking 006 through 009 before shared integration.
ALTER TABLE booking.hotel_services
  ADD COLUMN version bigint NOT NULL DEFAULT 0 CHECK (version BETWEEN 0 AND 9007199254740991),
  ADD COLUMN updated_at timestamptz,
  ADD COLUMN updated_by uuid,
  ADD CONSTRAINT hotel_services_editor_metadata_check
    CHECK ((updated_at IS NULL) = (updated_by IS NULL));
