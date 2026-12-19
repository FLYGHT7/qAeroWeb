-- Verificación en dos pasos. Los secretos se guardan cifrados y los códigos de recuperación, como HMAC.
ALTER TABLE users
  ADD COLUMN totp_secret text,
  -- El secreto que se está configurando, hasta que su dueño escribe el primer código.
  ADD COLUMN totp_pending text,
  -- El último intervalo usado: un código no sirve dos veces.
  ADD COLUMN totp_last_step bigint;

ALTER TABLE sessions ADD COLUMN two_factor boolean NOT NULL DEFAULT false;

CREATE TABLE recovery_codes (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);
