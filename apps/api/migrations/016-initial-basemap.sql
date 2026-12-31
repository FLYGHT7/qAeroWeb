-- The basemap a project opens with, and the color to use when it has none.
ALTER TABLE projects
  ADD COLUMN basemap text NOT NULL DEFAULT 'streets',
  ADD COLUMN background text NOT NULL DEFAULT '#ffffff';
