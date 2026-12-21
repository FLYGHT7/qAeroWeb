ALTER TABLE users
  ADD COLUMN two_factor_required boolean NOT NULL DEFAULT false,
  ADD COLUMN temporary_password_state text CHECK (temporary_password_state IN ('unused', 'used'));
