-- A deleted project waits 30 days in the recycle bin. Empty while it is in use.
ALTER TABLE projects ADD COLUMN deleted_at timestamptz;
