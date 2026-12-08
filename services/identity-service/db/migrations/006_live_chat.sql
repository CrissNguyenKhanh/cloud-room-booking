-- 006: K12 Real-time Live Chat integrated with Support Tickets & Messages

ALTER TABLE identity.support_tickets
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'TICKET'
    CHECK (channel IN ('TICKET', 'LIVE_CHAT')),
  ADD COLUMN IF NOT EXISTS last_message_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS support_tickets_channel_status_lastmsg_idx
  ON identity.support_tickets (channel, status, last_message_at DESC);

ALTER TABLE identity.support_ticket_messages
  ADD COLUMN IF NOT EXISTS client_message_id text;

CREATE UNIQUE INDEX IF NOT EXISTS support_ticket_messages_client_dedup_idx
  ON identity.support_ticket_messages (ticket_id, sender_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS identity.support_ticket_reads (
  ticket_id uuid NOT NULL REFERENCES identity.support_tickets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, user_id)
);

CREATE INDEX IF NOT EXISTS support_ticket_reads_user_idx
  ON identity.support_ticket_reads (user_id, last_read_at DESC);
