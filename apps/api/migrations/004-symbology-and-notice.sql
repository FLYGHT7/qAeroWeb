-- The outline is no longer a checkbox: none, solid or dashed.
UPDATE layers SET style = (style - 'dashed')
  || jsonb_build_object('outline', CASE WHEN (style->>'dashed')::boolean THEN 'dashed' ELSE 'none' END);

-- Text shown when the project opens. Empty: no notice.
ALTER TABLE projects ADD COLUMN notice text NOT NULL DEFAULT '';
