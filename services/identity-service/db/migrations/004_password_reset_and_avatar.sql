-- 004: K03 Password Reset Tokens (single-use SHA-256 hash) and K05 internal avatar_public_id.

ALTER TABLE identity.users
  ADD COLUMN IF NOT EXISTS avatar_public_id text;

CREATE TABLE IF NOT EXISTS identity.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  requested_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_created_idx
  ON identity.password_reset_tokens (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_idx
  ON identity.password_reset_tokens (expires_at);
