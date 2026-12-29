-- Whoever knows the password of a project can view it without an account. A public one does not need it.
ALTER TABLE projects
  ADD COLUMN view_password text,
  ADD CONSTRAINT projects_password_check CHECK (view_password IS NULL OR NOT public);
