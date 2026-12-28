-- Shop owner accounts for the dashboard: who can sign in, their sessions, and
-- a record of recent sign-in attempts used to slow down password guessing.

CREATE TABLE IF NOT EXISTS owners (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email          text NOT NULL UNIQUE,          -- always stored in lower case
  password_hash  text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS owners_tenant_idx ON owners (tenant_id);

-- Only a hash of the session token is stored, so a copy of this table can't be
-- used to sign in.
CREATE TABLE IF NOT EXISTS owner_sessions (
  token_hash  text PRIMARY KEY,
  owner_id    uuid NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS owner_sessions_owner_idx ON owner_sessions (owner_id);

CREATE TABLE IF NOT EXISTS auth_attempts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key_hash    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_attempts_key_idx ON auth_attempts (key_hash, created_at);
