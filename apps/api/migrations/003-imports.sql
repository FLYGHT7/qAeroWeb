-- Conserva el archivo original separado del GeoJSON normalizado que entrega el visor.
CREATE TABLE imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_slug text NOT NULL REFERENCES projects (slug) ON DELETE CASCADE,
  file_name text NOT NULL,
  format text NOT NULL CHECK (format IN ('kml', 'shapefile', 'geojson')),
  source_crs text NOT NULL,
  warnings jsonb NOT NULL,
  original bytea NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX imports_project_idx ON imports (project_slug);

-- Las capas de muestra no tienen importación.
ALTER TABLE layers ADD COLUMN import_id uuid REFERENCES imports (id);
CREATE INDEX layers_import_idx ON layers (import_id);
