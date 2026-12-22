-- SVG icons uploaded for the markers of a project. A layer names its icon in its style as "svg:<id>".
CREATE TABLE icons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_slug text NOT NULL REFERENCES projects (slug) ON DELETE CASCADE,
  name text NOT NULL,
  svg text NOT NULL
);
CREATE INDEX icons_project_idx ON icons (project_slug);
