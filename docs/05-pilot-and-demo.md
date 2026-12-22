# Phase 5 · Pilot and demo

The pilot has two projects, **Honduras Drone Map** and **Santa Rosa**. Load them with `npm run db:seed:pilot`, which downloads the sources of the [original map](https://flyght7.com/hondurasdronemap/map.html) and runs them through the same converter as imports. The settings are in `apps/api/src/pilot.ts`.

## Where the data comes from

The nine sources are in `https://flyght7.com/hondurasdronemap/data/`. On December 19, 2026 they were still the same as the ones inventoried on the 18th. The command compares their SHA-256 hash and warns if any changes. "Published" is the date given by the server, not the date of the data.

| File | Features | Bytes | Published | SHA-256 (start) |
| --- | --- | --- | --- | --- |
| `airportsMOD.geojson` | 72 | 20,771 | 2021-04-06 | `0d56e5dcfbd9` |
| `areas_airportsMOD.geojson` | 72 | 299,706 | 2021-04-06 | `34c1775d5ebb` |
| `airports.geojson` | 156 | 66,675 | 2020-11-03 | `ebc5e071dda0` |
| `areas_airports.geojson` | 156 | 1,075,989 | 2020-11-03 | `031ef2125b44` |
| `zprd.geojson` | 14 | 219,129 | 2020-11-03 | `7a539c5232fe` |
| `areas_protegidas.geojson` | 254 | 10,937,393 | 2020-11-03 | `dd18b99791e4` |
| `hidroelectrica.geojson` | 260 | 84,381 | 2020-11-03 | `f4e67885c8d5` |
| `termicas.geojson` | 19 | 4,811 | 2020-11-03 | `439ac9d42d9d` |
| `eolica.geojson` | 7 | 1,639 | 2020-11-03 | `fd735413d4c1` |

The aeronautical data is five to six years old. The project's notice refers to AHAC for the official information.

## Comparison with the original

- **Data.** 1,010 features, all with the same attributes. 992 keep their geometry, with a maximum difference of 5 × 10⁻⁸ degrees (about 5 mm) from rounding. The 18 invalid ones were repaired, and their area differs by at most 0.00003% from the area obtained by repairing the source.
- **Santa Rosa.** The area and the marker are identical to the source.
- **View.** It matches the original on a 1400 × 850 px map.
- **Layers.** Same order, colors and outlines, and the same seven visible on opening. Screenshots of each layer were compared.

Differences:

- Layer names, legends and the notice are in English. The original is in Spanish.
- The zones layer is called "Prohibited, Restricted and Danger Areas". The original says "Protegidas" (protected), although its code describes them as *Prohibited*.
- The notice keeps its content, with the typos fixed and the official name of AHAC: Agencia Hondureña de **Aeronáutica** Civil.
- The markers use Lucide icons. The credit to UNAH is in the text of the notice, without logos.
- Lines are 2 px wide and opaque. In the original, zone lines are 1 px wide and all of them are slightly transparent.
- The 2D map uses another projection, so shapes look 3.5% wider for their height than in the original.
- The basemap is Streets, with Satellite as the other option. The original opens with a dark CARTO one that on December 19, 2026 showed "API KEY REQUIRED" across the whole map.
- It does not include the user's location or the temporary loading of local files.

## Demo script

Beforehand: load the pilot and create the Admin (see the [README](../README.md)). Have the files in `samples/` at hand.

1. The **Admin** creates a WebEditor and a Viewer account in **Account → Users**, and shares both pilot projects with the Viewer.
2. The **WebEditor** creates a project with **New** and imports `demo.geojson`, `demo-epsg32616.zip` and `demo.kml`. The polygon in the ZIP falls on the one in the GeoJSON.
3. They frame the data with **Go to layer**, save the view, write a notice, and change the name, color by `nombre`, outline, icon and order of a layer.
4. They try to import a ZIP without `.dbf`. The message says which file is missing, and no layer is created.
5. They share the project with the Viewer by email.
6. The **Viewer** signs in, reads the notice and opens the three projects. They click an airport to see its details, turn off layers in **Layers** and switch between 2D and 3D. Reloading brings back what was saved.
7. They sign out. The direct address of a layer in a private project answers 401, and with another account without permission, 404.

The walkthrough was tested in full in Chrome on a throwaway database. The accounts were created through the API. It was also checked that a Viewer gets 403 when editing, importing, deleting or changing the notice.

## Pending for real use

- Choosing map features with the keyboard. The panels, the controls and the notice can already be used with it.
- A source for Protected Areas with correct accents.
- Confirming that the aeronautical data is current, and who updates it.
- Repeating the measurements on the VPS. Protected Areas with an outline is less than 1 s from the 5 s limit on a computer with a GPU.
- Permission to use the UNAH logo, if it is to be shown.
