-- 006 is provisional pending coordination with the team.
CREATE TABLE booking.hotel_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120 AND name !~ '(^[[:space:]]|[[:space:]]$)'),
  image_url text CHECK (image_url ~ '^https://[^/@?#[:space:]]+([/?#][^[:space:]]*)?$'),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 1000 AND description !~ '(^[[:space:]]|[[:space:]]$)'),
  price integer NOT NULL CHECK (price >= 0),
  currency text NOT NULL CHECK (currency = 'VND'),
  status text NOT NULL CHECK (status IN ('AVAILABLE', 'UNAVAILABLE'))
);
