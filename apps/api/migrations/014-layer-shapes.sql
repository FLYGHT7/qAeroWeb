-- What the features of a layer are drawn as, for its symbol in the list. PostgreSQL keeps it up to date.
ALTER TABLE layers ADD COLUMN shapes text[] NOT NULL GENERATED ALWAYS AS (
  CASE WHEN jsonb_path_exists(geojson, '$.features[*].geometry ? (@.type like_regex "Point$" || exists(@.geometries.** ? (@.type like_regex "Point$")))')
    THEN ARRAY['point'] ELSE '{}' END ||
  CASE WHEN jsonb_path_exists(geojson, '$.features[*].geometry ? (@.type like_regex "LineString$" || exists(@.geometries.** ? (@.type like_regex "LineString$")))')
    THEN ARRAY['line'] ELSE '{}' END ||
  CASE WHEN jsonb_path_exists(geojson, '$.features[*].geometry ? (@.type like_regex "Polygon$" || exists(@.geometries.** ? (@.type like_regex "Polygon$")))')
    THEN ARRAY['polygon'] ELSE '{}' END
) STORED;
