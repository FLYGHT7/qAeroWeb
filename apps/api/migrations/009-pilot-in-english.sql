-- The pilot projects were loaded in Spanish. Only texts that nobody has edited since are replaced.
UPDATE projects SET notice = $notice$This application is not operational at this time. It is a research project carried out with the Department of Aeronautical Sciences of the National Autonomous University of Honduras (UNAH).

The official information is the one in the Mandatory Compliance Circular (Circular de Obligatorio Cumplimiento, COC) issued by the Honduran Civil Aviation Agency (AHAC).

Make sure you meet all legal requirements.$notice$
WHERE slug IN ('honduras-drone-map', 'santa-rosa') AND notice = $notice$Esta aplicación no es operacional por el momento y es un proyecto de investigación en conjunto con el Departamento de Ciencias Aeronáuticas de la Universidad Nacional Autónoma de Honduras (UNAH).

La información oficial es la contenida en la Circular de Obligatorio Cumplimiento (COC) emitida por la Agencia Hondureña de Aeronáutica Civil (AHAC).

Asegúrese de cumplir con todos los requisitos de ley.$notice$;

UPDATE layers SET name = pilot.english
FROM (VALUES
  ('honduras-drone-map', 'mod-aeropuertos', 'MOD Aeropuertos y Helipuertos', 'MOD Airports and Heliports'),
  ('honduras-drone-map', 'mod-areas', 'MOD Áreas alrededor de Aeropuertos y Helipuertos', 'MOD Areas around Airports and Heliports'),
  ('honduras-drone-map', 'aip-aeropuertos', 'AIP Aeropuertos y Helipuertos', 'AIP Airports and Heliports'),
  ('honduras-drone-map', 'aip-areas', 'AIP Áreas alrededor de Aeropuertos y Helipuertos', 'AIP Areas around Airports and Heliports'),
  ('honduras-drone-map', 'zprd', 'Zonas Prohibidas, Restringidas y Peligrosas', 'Prohibited, Restricted and Danger Areas'),
  ('honduras-drone-map', 'areas-protegidas', 'Áreas Protegidas', 'Protected Areas'),
  ('honduras-drone-map', 'hidroelectricas', 'Centrales Hidroeléctricas', 'Hydroelectric Plants'),
  ('honduras-drone-map', 'termica', 'Energía Térmica', 'Thermal Power'),
  ('honduras-drone-map', 'eolica', 'Energía Eólica', 'Wind Power'),
  ('santa-rosa', 'area', 'Área de 3 km', '3 km area')
) AS pilot (project_slug, id, spanish, english)
WHERE layers.project_slug = pilot.project_slug AND layers.id = pilot.id AND layers.name = pilot.spanish;

UPDATE layers SET style = replace(replace(replace(replace(replace(replace(style::text,
    '"label": "Radio de 1 km"', '"label": "1 km radius"'),
    '"label": "Radio de 3 km"', '"label": "3 km radius"'),
    '"label": "Radio de 5 km"', '"label": "5 km radius"'),
    '"label": "Prohibida"', '"label": "Prohibited"'),
    '"label": "Restringida"', '"label": "Restricted"'),
    '"label": "Peligrosa"', '"label": "Danger"')::jsonb
WHERE project_slug = 'honduras-drone-map' AND id IN ('mod-areas', 'aip-areas', 'zprd');
