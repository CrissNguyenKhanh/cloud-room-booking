-- 005: K02 Google OAuth 2.0 / OIDC Account Identities

ALTER TABLE identity.users
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'local';

CREATE TABLE IF NOT EXISTS identity.oauth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google')),
  provider_user_id text NOT NULL,
  email text NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT oauth_identities_provider_subject_unique UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS oauth_identities_user_provider_idx
  ON identity.oauth_identities (user_id, provider);
