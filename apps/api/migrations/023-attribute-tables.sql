-- Whether whoever sees the layer can open its attribute table.
ALTER TABLE layers ADD COLUMN table_shown boolean NOT NULL DEFAULT false;
