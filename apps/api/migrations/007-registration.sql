-- Quien se registra queda a la espera: un Admin aprueba la cuenta o la rechaza.
ALTER TABLE users
  ADD COLUMN requested boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT users_requested_inactive CHECK (NOT (requested AND active));
