CREATE TABLE projects (
  slug text PRIMARY KEY,
  name text NOT NULL,
  bounds double precision[] NOT NULL CHECK (cardinality(bounds) = 4)
);

CREATE TABLE layers (
  project_slug text NOT NULL REFERENCES projects (slug) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  visible boolean NOT NULL,
  style jsonb NOT NULL,
  geojson jsonb NOT NULL,
  PRIMARY KEY (project_slug, id)
);
