-- People who register have to wait: an Admin approves or rejects the account.
ALTER TABLE users
  ADD COLUMN requested boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT users_requested_inactive CHECK (NOT (requested AND active));
