-- A Viewer who can also comment on the projects shared with them.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'web_editor', 'commentator', 'viewer'));
