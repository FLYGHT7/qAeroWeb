-- La contraseña que pone un Admin es temporal: su dueño debe cambiarla antes de usar el visor.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
