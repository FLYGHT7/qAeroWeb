-- Two-step verification. Secrets are stored encrypted, and recovery codes as HMACs.
ALTER TABLE users
  ADD COLUMN totp_secret text,
  -- The secret being set up, until its owner enters the first code.
  ADD COLUMN totp_pending text,
  -- The last interval used: a code does not work twice.
  ADD COLUMN totp_last_step bigint;

ALTER TABLE sessions ADD COLUMN two_factor boolean NOT NULL DEFAULT false;

CREATE TABLE recovery_codes (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);
