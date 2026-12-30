-- The attributes that are not shown when a feature is chosen.
ALTER TABLE layers ADD COLUMN hidden_fields text[] NOT NULL DEFAULT '{}';
