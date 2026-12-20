-- A public project can be viewed without an account.
ALTER TABLE projects ADD COLUMN public boolean NOT NULL DEFAULT false;
