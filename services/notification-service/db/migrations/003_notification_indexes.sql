-- 003: Indexes for unread count and type filtering in notification center.
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON notification.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS notifications_type_created_idx
  ON notification.notifications (type, created_at DESC);
