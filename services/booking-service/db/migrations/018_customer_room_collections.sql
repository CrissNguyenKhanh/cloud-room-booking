CREATE TABLE booking.room_wishlist (
  user_id uuid NOT NULL,
  room_id uuid NOT NULL REFERENCES booking.rooms(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, room_id)
);

CREATE INDEX room_wishlist_user_created_idx
  ON booking.room_wishlist (user_id, created_at DESC);

CREATE TABLE booking.recently_viewed_rooms (
  user_id uuid NOT NULL,
  room_id uuid NOT NULL REFERENCES booking.rooms(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, room_id)
);

CREATE INDEX recently_viewed_rooms_user_viewed_idx
  ON booking.recently_viewed_rooms (user_id, viewed_at DESC);
