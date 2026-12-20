# Phase 0 · FLYGHT7 pilot scope

The pilot brings together two projects of the same viewer. The first recreates the layers, view and symbology of Honduras Drone Map. The second shows the blue area of Santa Rosa, Cortés, with its marker. Admin and WebEditor can create projects and share them with Viewer accounts. A Viewer signs in and views their authorized projects in 2D and 3D, with the layer controls on the right.

This document describes the scope as agreed at the start. Since phase 6, [public projects open without an account](06-public-access-and-english.md).

## Honduras Drone Map inventory

The published HTML loads nine GeoJSON files. On December 18, 2026 all nine were downloaded and 1,010 features were read, with CRS84 declared, in longitude and latitude order. The downloaded files take 12.71 MB in total. The original map opens centered on latitude 15.292 and longitude −86.291, at Leaflet zoom 8. It is the visual reference for the project's initial view. [Honduras Drone Map](https://flyght7.com/hondurasdronemap/map.html)

Layer names are translated here and in the viewer. File names, attributes and their values stay as they are in the source.

| Layer | Data | Attributes and style in the original |
| --- | --- | --- |
| MOD Airports and Heliports | 72 points · [airportsMOD.geojson](https://flyght7.com/hondurasdronemap/data/airportsMOD.geojson) | `Nombre`, `Cod_OACI`, `Tipo`, `Operacion`. Airport icon. Listed in the selector. The HTML initially turns on the AIP point layer. |
| MOD Areas around Airports and Heliports | 72 multipolygons · [areas_airportsMOD.geojson](https://flyght7.com/hondurasdronemap/data/areas_airportsMOD.geojson) | `Nombre`, numeric `radio_km`. Dashed outline. 5 km magenta, 3 km blue and 1 km dark red. |
| AIP Airports and Heliports | 156 points · [airports.geojson](https://flyght7.com/hondurasdronemap/data/airports.geojson) | `AirportNam`, `Departamen`, `TYPE`. Airport icon. |
| AIP Areas around Airports and Heliports | 156 multipolygons · [areas_airports.geojson](https://flyght7.com/hondurasdronemap/data/areas_airports.geojson) | `AirportNam`, `buffer_rad` as text. Dashed outline. 5 km magenta, 3 km blue and 1 km dark red. |
| Prohibited, Restricted and Danger Areas | 14 polygons · [zprd.geojson](https://flyght7.com/hondurasdronemap/data/zprd.geojson) | `area_id`, `area_name`, `lower_limit`, `upper_limit`. `type_area` gives red to P, orange to R and yellow to D. |
| Protected Areas | 254 multipolygons · [areas_protegidas.geojson](https://flyght7.com/hondurasdronemap/data/areas_protegidas.geojson) | `nombre`, `categoria`, `inst_legal`, `sector`, `sub_zona`. Green. |
| Hydroelectric Plants | 260 points · [hidroelectrica.geojson](https://flyght7.com/hondurasdronemap/data/hidroelectrica.geojson) | `Proyecto`, `Empresa`, `Capacidad`, `Estado`. Hydroelectric icon. |
| Thermal Power | 19 points · [termicas.geojson](https://flyght7.com/hondurasdronemap/data/termicas.geojson) | `Proyecto`, `Empresa`, `Capacidad`, `Estado`. Thermal plant icon. |
| Wind Power | 7 points · [eolica.geojson](https://flyght7.com/hondurasdronemap/data/eolica.geojson) | `Proyecto`, `Departamen`, `Estado`. Wind turbine icon. |

- **Preliminary validation.** GDAL marked 16 geometries of Protected Areas and 2 of Prohibited, Restricted and Danger Areas as invalid. The import phase tests how to report and treat them while keeping the source files. Protected Areas, at 10.94 MB, is the load sample for the map trial.
- **Source and notice.** Keep the notice of the original map, which presents it as research material of FLYGHT7 and UNAH and refers to AHAC for the official information. Record the source and version of the data used in the pilot. [Notice of the original map](https://flyght7.com/hondurasdronemap/map.html) · [Article on the prototype published by UNAH](https://revistas.unah.edu.hn/index.php/CE/article/download/239/211/417)
- **Source files.** The nine working copies were downloaded for the inventory. The links in the table allow getting them again. The samples in `samples/` are made up and can be used to develop and demonstrate importing.

## Second project · Santa Rosa

The blue circle in the screenshot matches the 3 km area of **Santa Rosa**, in Cortés. The original layer identifies it with `AirportNam = "SANTA ROSA"`, `gid = 131` and `buffer_rad = "3"`. The same `gid` identifies its marker in the AIP point layer. It is about 10.43 km east and 1.84 km north of the center of the magenta circle of Ramón Villeda Morales, which matches the relative position in the screenshot. [AIP area](https://flyght7.com/hondurasdronemap/data/areas_airports.geojson) · [AIP points](https://flyght7.com/hondurasdronemap/data/airports.geojson)

Create the **Santa Rosa** project with the blue area `#00A2FF`, with a dashed outline, and its marker as two layers that can be toggled separately. Use the source polygon and frame the project around Santa Rosa. The magenta circle of the screenshot stays in the general Honduras Drone Map project.

## Import samples

| File | What it checks |
| --- | --- |
| [demo.geojson](../samples/demo.geojson) | A collection in longitude and latitude with a polygon and a point with Z. Checks mixed geometries, attributes and accented text. |
| [demo.kml](../samples/demo.kml) | A line with three heights and a declared style. Checks the horizontal position and the treatment of height when switching between 2D and 3D. |
| [demo-epsg32616.zip](../samples/demo-epsg32616.zip) | The same polygon as the GeoJSON, projected to WGS 84 / UTM zone 16N. Includes `.shp`, `.shx`, `.dbf`, `.prj` and `.cpg`. Once reprojected it must match the reference polygon and keep `codigo`, `nombre` and `radio_km`. |

The attributes of the samples stay in Spanish on purpose: they check that accents survive the import.

The three files were opened with GDAL. The reprojected Shapefile matches the GeoJSON vertices to seven decimals and keeps its attributes and accents. GDAL also read the three heights of the KML. To test importing with real data, use the airport areas first and then the Protected Areas layer.

## Access by project

The viewer requires signing in. A Viewer account gets read access to each project through a permission given by an Admin or WebEditor.

| Role | Access |
| --- | --- |
| Admin | Create and edit any project. Manage users and roles. Give and remove Viewer access to any project. |
| WebEditor | Create projects, import files and edit layers in their projects or the ones assigned to them. Give and remove Viewer access in those projects. |
| Viewer | View the projects shared with their account. Change the view and layer visibility during their session. |

In the pilot, giving access to a Viewer account lets it view that project. The list, the map and its layer data apply the same permission. Admin and WebEditor manage access from the project's actions.

## Interface and demo walkthrough

The design reference is `arcgis_qOLS`. The viewer keeps the rounded bar, the translucent dark panels, the blue accent, the typography and the controls over the map. On desktop, **Layers** docks on the right and can be closed. Below 1,100 px it goes over the map and can be closed without losing the layer selection. If there are two panels, one opens at a time, as in `arcgis_qOLS`. The bar gives access to the project and the panel. The 2D/3D switch keeps the general view and the visible layers.

1. Admin and WebEditor can create projects. In the demo, a WebEditor creates a test project and uploads the three files in `samples/`. The Shapefile polygon matches the GeoJSON one when both are on, and the names keep their accents.
2. The WebEditor sets names, order, style and initial visibility, and shares the project with a Viewer account.
3. With access given, the Viewer signs in and opens Honduras Drone Map and Santa Rosa independently. They toggle layers from **Layers**, go from 2D to 3D and back to 2D keeping their view and selection. Their visibility changes are local to their view.
4. On a narrow screen, the Viewer opens and closes **Layers** and can use the map again with the same settings. On desktop, the panel stays on the right, next to the map.
5. Try the project with an authorized Viewer account, another Viewer account without permission and an anonymous session. Requests for the map and its layers require access, even by direct URL. Check that a Viewer's changes are limited to their view. An invalid import produces a message that says what to fix.
