-- El contorno deja de ser una casilla: sin contorno, continuo o discontinuo.
UPDATE layers SET style = (style - 'dashed')
  || jsonb_build_object('outline', CASE WHEN (style->>'dashed')::boolean THEN 'dashed' ELSE 'none' END);

-- Texto que se muestra al abrir el proyecto. Vacío: no hay aviso.
ALTER TABLE projects ADD COLUMN notice text NOT NULL DEFAULT '';
