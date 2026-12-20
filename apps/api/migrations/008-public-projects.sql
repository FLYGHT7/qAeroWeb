-- Un proyecto público se puede consultar sin cuenta.
ALTER TABLE projects ADD COLUMN public boolean NOT NULL DEFAULT false;
