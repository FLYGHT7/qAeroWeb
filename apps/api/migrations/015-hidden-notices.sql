-- A notice can be hidden without deleting its text.
ALTER TABLE projects ADD COLUMN notice_shown boolean NOT NULL DEFAULT true;
