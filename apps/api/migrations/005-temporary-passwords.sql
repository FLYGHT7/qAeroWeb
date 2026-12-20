-- A password set by an Admin is temporary: its owner must change it before using the viewer.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
