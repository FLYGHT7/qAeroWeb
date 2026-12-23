-- A file with several layers keeps them in a group with its name.
CREATE TABLE layer_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_slug text NOT NULL REFERENCES projects (slug) ON DELETE CASCADE,
  name text NOT NULL,
  UNIQUE (project_slug, id)
);

-- The group belongs to the same project as the layer.
ALTER TABLE layers
  ADD COLUMN group_id uuid,
  ADD CONSTRAINT layers_group_fkey FOREIGN KEY (project_slug, group_id) REFERENCES layer_groups (project_slug, id);
CREATE INDEX layers_group_idx ON layers (group_id);

-- Files imported before. If their layers were moved apart they stay loose: joining them would change what is drawn on top.
WITH placed AS (
  SELECT import_id, row_number() OVER (PARTITION BY project_slug ORDER BY position, id) AS place FROM layers
), together AS (
  SELECT import_id FROM placed WHERE import_id IS NOT NULL
  GROUP BY import_id HAVING count(*) > 1 AND max(place) - min(place) + 1 = count(*)
)
INSERT INTO layer_groups (id, project_slug, name)
SELECT i.id, i.project_slug, left(regexp_replace(i.file_name, '\.[^.]+$', ''), 120)
FROM imports i JOIN together t ON t.import_id = i.id;
UPDATE layers SET group_id = import_id WHERE import_id IN (SELECT id FROM layer_groups);
