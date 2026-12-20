# Verification notes

Measurements and walkthroughs of phases 1 to 5, as recorded at the time.

Verified with PostgreSQL 17 in Docker, Chrome 159 on Linux and WebGL by GPU (NVIDIA RTX 3050 Laptop through ANGLE). Type checking, tests (30 for the API and 8 for the interface) and build passed. `/api/health` answers with the database as `ok`.

- **Santa Rosa:** the blue area and the marker are drawn in their position. Moving the map, turning off the marker and switching between 2D and 3D keep the view and the layers. The first version went back to the project view when going from 2D to 3D; it was fixed in phase 2.
- **Load test (Protected Areas):** 6612.7 kB. The API delivers it in about 0.05 s and the browser reports a 0.1 s download. Three measurements from request to render: 2 s, 1.4 s and 1.3 s. The median is 1.4 s, below the 5 s threshold, so simplification by zoom is not needed for now.
- **Sample:** 238 of 254 geometries valid; 16 skipped by GDAL.

To be repeated with a heavier basemap or from a VPS: the figures are local, with the layer already in the system cache.

**Phase 2.** The tests cover each route as anonymous, Admin, WebEditor and Viewer with and without access, as well as an expired session, a deactivated account, a role change, the last Admin, the attempt limit and a foreign origin. The whole flow was walked through in Chrome: an Admin creates the accounts, a WebEditor creates and shares a project, and a Viewer opens it and stops seeing it when access is removed. The panels were reviewed at 1916, 520, 390 and 320 px wide.

**Phase 3.** The Shapefile polygon matches the GeoJSON one to seven decimals and keeps its attributes and accents. The KML keeps its three heights. The `arcgis_qOLS` GeoJSON in EPSG:3116 falls on the El Dorado runway. The nine layers of Honduras Drone Map were imported in full: 1,010 features, with the 18 invalid geometries repaired and none skipped. The tests also cover damaged or incomplete files, ZIPs with dangerous paths or too large, simultaneous imports and permissions.

The visual walkthrough was done in headless Chrome 159, with the NVIDIA GPU, at 1400 and 360 px wide. Medians of three local loads of the complete Protected Areas (254 features, 10.1 MB):

- Without outline: 2.5 s.
- With a dashed outline: 4.8 s, close to the 5 s limit. That is why the polygon outline is optional.
- All nine layers at once, with that outline: 4.7 s in a single load. It should be repeated on the VPS.

**Phase 4.** At twelve points of Honduras Drone Map, the feature details were compared with a separate spatial query made with GDAL, in 2D and 3D: every expected feature appears, with the same attributes. Only one point shows one more, a zone 2.4 px away, within the 5 px click tolerance. The P, R and D zones and the 1, 3 and 5 km radii use the colors of the original map. With a Viewer account, turning off layers sends no changes to the API, and reloading brings back what was saved. The interface was reviewed at 1400, 1100, 1099, 768, 390 and 320 px.

Local medians until drawn, in headless Chrome 159 with the NVIDIA GPU:

- Protected Areas without outline: 2.6 s. With 19 colors by category: 2.7 s.
- Protected Areas with outline: 4.1 s (4.8 s before simplifying the line).
- All nine layers at once: 3 s without an outline on Protected Areas and 4.2 s with it.

**Phase 5.** Both pilot projects were compared with their sources and with the original map, and the demo was walked through in full with the three accounts. Medians of five loads of Honduras Drone Map with a solid outline: 4.1 s with the seven initial layers and 4.2 s with all nine. An earlier bug was fixed: after turning a marker layer off and on, the markers did not reappear until the map moved. [Details](05-pilot-and-demo.md)
