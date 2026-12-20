# FLYGHT7 · Web map viewer

Work list by phases, companion to `arcgis_qOLS`. The viewer prepares map projects from geospatial files and shows them in 2D and 3D. Each phase gets its own plan when its turn comes.

## Scope

- **The `arcgis_qOLS` interface.** Keep the full-screen map, the rounded top bar, the dark folding panels and the style of the controls. In the viewer, the right panel is called **Layers** and turns each layer on and off. The **Viewer** view shows the viewing controls.
- **Projects.** Admin and WebEditor can create projects. Each project stores its layers, order, style, initial visibility and view. The same application must serve to prepare maps of different countries and share them with authorized accounts, project by project.
- **Import.** The first version covers KML, Esri Shapefile and GeoJSON. Validate zipped Shapefiles as the way to upload their files together. Other formats are prioritized with concrete samples and use cases.
- **Pilot.** Recreate Honduras Drone Map and prepare a second project centered on Santa Rosa, Cortés, with the marker and the blue 3 km area of the screenshot. [Honduras Drone Map](https://flyght7.com/hondurasdronemap/map.html)
- **References for map interaction.** [ArcGIS Experience](https://experience.arcgis.com/experience/7edef7d4da9340139faee88a1b4f6c9f) · [ENAIRE Insignia](https://insignia.enaire.es/) · [Insignia help on maps and layers](https://insignia.enaire.es/ayuda/help.html)

## Roles

| Role | Initial scope |
| --- | --- |
| Admin | Create and manage projects, manage users and roles, and give or remove Viewer access. |
| WebEditor | Create projects, import files, set up layers, and give or remove Viewer access in the projects they can edit. |
| Viewer | Sign in and view the projects that an Admin or WebEditor shared with them. They can switch between 2D and 3D and turn layers on or off during their session. |

Since phase 6, public projects can also be viewed without an account.

## Starting architecture

| Component | Basis |
| --- | --- |
| Web | React, TypeScript and Vite. Try Cesium first, because `arcgis_qOLS` uses it, and check both modes with the pilot layers. Review which of our own styles and components can be reused. |
| API | Node.js and TypeScript. The API, on the same origin, handles sessions, project permissions, imports and layer delivery. The server applies permissions to the map and to its data. |
| Data | PostgreSQL with its own database, role and migrations. Store accounts, projects, layer settings and import metadata. Decide where to keep originals and normalized geometries. Consider PostGIS depending on the volume and the spatial queries needed. |
| Integration | `arcgis_qOLS` keeps calculating the surfaces. Try its GeoJSON export as one more input, and verify the transformation of the projected CRS and the treatment of heights. |
| Production | FLYGHT7 Linux VPS with Nginx, HTTPS and a Node service managed by systemd, following the setup of the existing projects. |

## Phase 0 · Pilot scope

[Phase document](00-pilot-scope.md)

- [x] Find and inventory the nine published layers of Honduras Drone Map, with their attributes, symbology and original notice.
- [x] Prepare and verify KML, Shapefile and GeoJSON samples, including a layer in a projected CRS.
- [x] Document the minimum demo walkthrough and how the `arcgis_qOLS` UI behaves on desktop and narrow screens.
- [x] Identify the blue Santa Rosa area and its marker in the AIP layers of the original map.
- [x] Define access by account, with permission per project given by an Admin or WebEditor.

## Phase 1 · Technical base and map trial

[Running and verifying locally](../README.md)

- [x] Start the web app, API and PostgreSQL locally, with migrations and test data.
- [x] Build the trial viewer with Cesium 2D and 3D, satellite and streets, and measured layer loading.
- [x] Decide how to store originals, geometries and styles, and how to deliver layers by project.
- [x] Verify startup on PostgreSQL and measure position, view changes and load times in Chrome. Results in [the verification notes](verification.md).

## Phase 2 · Accounts, roles and projects

[Accounts and permissions](../README.md)

- [x] Implement sessions and the Admin, WebEditor and Viewer permissions, checked in the API.
- [x] Let Admin and WebEditor create projects and set their name, view, layers and initial visibility.
- [x] Let Admin and WebEditor share a project with a Viewer account, according to their permissions. Verify access by project, by direct URL and to the layer data.

New projects start without layers. The order, name and style of the layers are set in phase 3.

## Phase 3 · Importing and editing layers

[Formats and limits](../README.md)

- [x] Import KML, Esri Shapefile and GeoJSON into a project. Show which layers were created, and give errors that say what to do about invalid data, incomplete files or exceeded limits.
- [x] Normalize geometries keeping their attributes, and document what is supported of the symbology, the CRS and the vertical reference. Check the result against the source samples.
- [x] Let Admin and WebEditor change the name, order, style and initial visibility of each layer.

## Phase 4 · Viewing interface

- [x] Adapt the `arcgis_qOLS` UI to the viewer. Keep the map as the central area and use **Layers** in the folding right panel.
- [x] Show the 2D/3D switch, and keep the area of interest and the visible layers when changing mode.
- [x] Let people turn layers on and off independently. Verify that a Viewer's change affects only their own view and keeps the saved project settings.
- [x] Review the bar, the map and the panel on desktop and narrow screens.
- [x] Color layers by an attribute, with a legend, and show the attributes of the clicked feature.

[Use](../README.md) · [Verification](verification.md)

Protected Areas has damaged accents from its source ("Islas de la Bahoa"); fixing them requires a better source.

## Phase 5 · Pilot and demo

- [x] Set up Honduras Drone Map and Santa Rosa as independent projects in the same application.
- [x] Compare view, geometry, attributes and symbology with the sources. Verify that the applicable notices of the original map are shown. [Honduras Drone Map](https://flyght7.com/hondurasdronemap/map.html)
- [x] Demonstrate the whole flow. An Admin or WebEditor creates a project, imports the three initial formats and gives access to a Viewer account. The Viewer signs in, opens a shared project, switches between 2D and 3D and toggles layers from **Layers**.
- [x] Try an invalid import, an attempt to edit as Viewer and direct access to data without permission. Record the changes pending for real use.
- [x] Tilt and rotate the 3D view with the same gestures as `arcgis_qOLS`, and go back to the view from above.

[Sources, comparison, demo script and pending work](05-pilot-and-demo.md)

## Phase 6 · Publication and deployment

- [x] Allow deleting projects from the interface, with confirmation.
- [x] Push the code to `FLYGHT7/qAeroWeb`, the repository Antonio created. Use only the user's account and identity as author, without co-authors.
- [x] Open public projects without an account, in English by default. [Phase document](06-public-access-and-english.md)
- [x] Set up the domain, service and PostgreSQL database of the viewer on the VPS, with HTTPS and automatic publishing.
- [ ] Complete the shared access, permission and performance tests with the agreed volume.
- [ ] Check the PostgreSQL backup and restore, and the return to the previous version of the application.

## Phase 7 · Operation

- [ ] Decide who updates the maps and who looks after the service, the logs and the backups.
- [ ] Add maps of other countries as new projects, and prioritize more formats according to their use.
