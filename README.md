# qAeroWeb

Web viewer of aeronautical data, live at [flyght7maps.duckdns.org](https://flyght7maps.duckdns.org).

It shows KML, Shapefile and GeoJSON layers on a 2D or 3D map. Public projects open from their link, without an account. React, Vite and Cesium draw the map; a Node.js API keeps accounts, permissions, projects and layers in PostgreSQL.

Found a problem or have an idea? [Open an issue](https://github.com/FLYGHT7/qAeroWeb/issues).

## Run it locally

You need Node 26, Docker Compose and Python 3 with GDAL (`python3-gdal` on Ubuntu, `python-gdal` on Arch) to import files.

```sh
npm ci
cp -n .env.example .env
```

In `.env`, set `VIEWER_DB_PASSWORD`, and `VIEWER_SECRET_KEY` with the output of `openssl rand -base64 32`. To use your own PostgreSQL instead of Docker, set `DATABASE_URL`. Then:

```sh
npm run dev:local
```

Open [http://127.0.0.1:5175](http://127.0.0.1:5175/). This starts the database, applies the migrations and loads a sample project; you can run it again on the same data. The API listens on port 3005 and PostgreSQL on 55434. Change the ports in `.env`.

To create the first Admin, set `VIEWER_ADMIN_EMAIL` and `VIEWER_ADMIN_PASSWORD` (at least 12 characters) in `.env`, run this with the database up, then delete those two lines:

```sh
npm run admin:create
```

`npm run db:seed:pilot` adds the two pilot projects, **Honduras Drone Map** and **Santa Rosa**, both public. It downloads their sources and never changes a project that already exists.

`VIEWER_CESIUM_TOKEN` is optional and adds terrain and 3D buildings. The API gives it to every browser that opens the viewer, so limit it to the viewer's address and the `assets:read` scope. The published site has its own: see [`deploy/README.md`](deploy/README.md).

## Who can see and change a project

| Who | Projects | Sharing |
| --- | --- | --- |
| No account | Opens public projects from their link, and the ones with a password. | No. |
| Viewer | Views the projects shared with them, and opens public projects from their link. | No. |
| Commentator | The same as a Viewer, and comments on the projects shared with them. | No. |
| WebEditor | Also creates projects, and edits their own and the ones an Admin assigns. | Gives and removes view access by email. |
| Admin | Views and edits all of them. | Gives view access to any account and edit access to WebEditor accounts. |

- **Public projects.** Projects start private. An Admin or the project's creator makes one public in **Project → Who can open the link**. Anyone with its link can then see all its layers and attributes.
- **Projects with a password.** Instead, they can choose **Anyone with the password** in the same place. Whoever has the link and the password can view the project without an account, but not edit it. The browser remembers it for 30 days, or until the password changes. The viewer never shows a saved password again.
- **Project links.** **Project → Link** copies the address of a project. A link opens only that project, and gives no access: without an account the project has to be public or have a password. These projects are not listed to anyone else, so without a link and without an account the map is empty.
- **Recycle bin.** An Admin or the project's creator deletes a project in **Project → Delete project**. For 30 days they can restore it in **New → Recycle bin**, with its layers, link and access. After that, it is deleted for good.
- **One rule.** Permissions live in `apps/api/src/access.ts`, and every route uses them, including the GeoJSON. A project you cannot see answers the same as one that does not exist.
- **Admin dashboard.** Open **Admin** in the toolbar or **Account → Admin dashboard**. The dashboard shows account and project counts, lets you search users, and lets you change their roles.
- **New accounts.** People who use **Create account** become active WebEditors and set up two-step verification at their first sign-in. Admins can also create an account by email and share the generated password. It works for one sign-in, and the user must replace it before continuing.
- **Display name.** The toolbar shows the name of who is signed in. That button opens **Account**, where they can change it.
- **Two-step verification.** Required for Admin and WebEditor. Admins can require it for a Viewer from the dashboard. Each account gets ten single-use recovery codes, which can be copied or downloaded as a CSV file when they are created. If someone loses their phone and codes, another Admin can reset verification in the dashboard. For the only Admin, run `npm run admin:reset-two-factor -- email@example.com` on the server.
- **`VIEWER_SECRET_KEY`** encrypts the two-step secrets. Keep it apart from the backups: if it is lost, every account has to set up verification again.
- **Sessions** last 8 hours. Deactivating an account or resetting its password ends them.

## Panels

**Layers** opens on the left. The button beside **Close** moves it to the other side, and the browser remembers the choice. The other panels and the chosen feature open on the opposite side, so the layers stay in view. On narrow screens there is one panel at a time.

## Language

The viewer opens in English. The **ES** button changes it to Spanish, and the browser remembers the choice. Project names, layer names, attributes and notices are data and are shown as they were written.

The English text is the key, and the Spanish is in `apps/web/src/spanish.ts` and `apps/api/src/spanish.ts`. Type checking fails if a translation is missing.

## Project settings

Whoever can edit a project changes these in **Project**, and saves them with **Save**.

- **Initial basemap.** Streets, satellite, one of the five [OpenFreeMap](https://openfreemap.org) styles, or none with a background color. Each person can choose another one on the map, without changing the project.
- **Notice.** A text that opens with the project, once per session. **Show the notice** hides it without deleting it: then only the people who edit the project can read it.

## Import layers

Admin and WebEditor import, order, edit and delete layers in **Layers**. They can choose several files, or drop them anywhere on the page. Each file is saved completely or not at all. **Delete several layers** marks many at once, or a whole group. A deleted layer can be brought back with **Undo** until the project is saved with **Save**.

| Format | Kept | Not imported |
| --- | --- | --- |
| GeoJSON (`.geojson`, `.json`) | Geometries and attributes. Accepts a CRS declared with an EPSG code or CRS84. | Styles. |
| Zipped Shapefile | Geometries and attributes. Needs `.shp`, `.shx` and `.dbf`. Each Shapefile becomes a layer. | `.sld` and `.lyr` symbology, and M values. |
| KML and KMZ | Geometries, `gx:Track` paths, name, description and `ExtendedData`. Each folder with features becomes a layer, with one color. With more than 50, the whole file is one layer and the attribute `folder` says the folder of each feature. | Icons, per-feature styles, images and links to other files. |

- **Choosing a file** imports it. There is no other step, unless the viewer needs its EPSG code.
- **Coordinates** are converted to WGS 84 with seven decimals. If the file does not declare its system, or the coordinates do not fit, the viewer asks for the EPSG code instead of guessing.
- **Heights** are kept as they come, but the map draws the layers on the ground, where a vertical line cannot be seen. Their vertical reference is neither checked nor converted. Vertical walls have no surface there: they are not imported, and the result says how many.
- **Invalid geometries** are repaired. The ones that cannot be repaired are skipped, and the result says how many.
- **Limits:** 25 MB per file, 100 MB unpacked, 50 layers and 60 seconds.
- **Order.** Drag a layer or a group by its handle, or use its arrows. A layer can be dropped in a group or out of it. The first one in the list is drawn on top.
- **Groups.** **Group layers** puts the chosen ones in a new group, in another one or in none, and the pencil beside a group renames it or takes it apart. A file with several layers keeps them in a group with its name. A group moves as one, and goes away with its last layer.
- **The original file** is kept until the last of its layers is deleted.

`apps/api/src/convert.py` does the conversion in a separate process, without the server's credentials.

## Colors by attribute

Whoever can edit a project picks **By attribute** in the settings of a layer, and each value gets its own color and its place in the legend.

- **Turning values off:** whoever sees the project can hide the features of a value with its box in the legend, in **Layers**. Their labels go too, and the search skips them. It is not saved, and the others still see them.

## Labels

Whoever can edit a project turns on **Show labels** in the settings of a layer, and picks the attribute to write next to each feature. The font, size, color and halo can be changed. Labels are drawn in 2D and 3D.

- **One label per feature:** below its marker, halfway along its longest line, or inside its largest area. Features without a value have none.
- **Fonts** are the ones of each device, so they can look a little different from one to another.
- **Turning them off:** whoever sees the project can hide the labels of a layer with the button beside its name in **Layers**. It is not saved, and the others still see them.
- **Limit:** 5,000 labels per layer. Labels that are close together can overlap.

## Choosing a feature

Clicking a feature shows its attributes and draws it in the selection color. Whoever can edit a project changes that color in **Project → Selection color**.

- **Panel or popup:** the button beside **Close** changes between a panel at the side and a popup beside the feature, which follows it when the map moves. The browser remembers the choice.
- **Which attributes are shown:** all of them, unless whoever can edit the project picks some in the settings of the layer. The attribute table and the search skip the hidden ones, but they are still in the GeoJSON that the browser downloads: this is not a way to protect them.

## Attribute table

Whoever can edit a project turns on **Let people open the attribute table** in the settings of a layer. Whoever sees the project then opens it with the button beside the layer, in **Layers**.

- **It lists what is drawn:** the features of a value turned off in the legend are not there.
- **Choosing a row** goes to its feature, and choosing a feature on the map marks its row. The columns can be sorted, and the rows filtered by any text.
- **100 rows at a time.** The filter and the order apply to all of them.

## Comments

Commentators, WebEditors and Admins write comments on the map of the projects shared with them. The button with a speech bubble opens the list, and **Add comment** asks for a place on the map and then for the text. **Draw** makes a freehand sketch instead, and its text is optional.

- **The Commentator role** is given in the Admin dashboard. Two-step verification is optional for it, as for a Viewer.
- **Who sees them:** only the people who can comment on the project. Viewers and people without an account do not, even if the project is public.
- **One layer per person.** Each one has a color, and the list turns their comments and sketches on and off. All of them are shown at first.
- **Changing them:** each person edits their own. Whoever can edit the project can also delete the ones of others.
- **Others' comments** arrive when the project or the list is opened.
- **Limits:** 2,000 characters per comment, 1,000 points per sketch and 1,000 comments per project.

## SVG icons

Whoever can edit a project picks an icon for each layer in **Marker icon**. Every project has 29 symbols for aeronautical charts, from [aeronautical_charting](https://github.com/antoniolocandro/aeronautical_charting) (MIT license), and can add its own in **Project → Icons**. Each project has its own icons, and whoever sees the project sees them.

- **By attribute.** When a layer is colored by an attribute, each value can also have its own icon. The others use the one of the layer.
- **QGIS parameters.** `param(fill)` takes the color of the layer, or the one of each attribute value. `param(outline)` keeps the color written in the icon until **Icon outline** is chosen. Other parameters use the value written in the icon.
- **Icons without parameters** keep their own colors.
- **Not accepted:** scripts, entities, and links to other files. Embedded PNG, JPEG, GIF and WebP images are accepted.
- **Limits:** 128 KB per icon and 100 icons per project.
- **An icon in use** cannot be deleted until its layers have another one.

The viewer always draws them as images, so the browser runs nothing inside them.

## Lines

**Line thickness**, in the settings of a layer, goes from 0.5 to 20 pixels. It is the same for the lines and for the outline of the areas, in 2D and 3D. Until it is changed, a layer keeps the usual one.

## Tests

The tests need PostgreSQL running. They use their own database, `web_viewer_map_test`, and empty it.

```sh
npm test
npm run typecheck
npm run build
```

`npm run build` fails if the result contains a token, a private value from `.env` or source maps.

## Deployment

GitHub Actions tests every change. When a change reaches `main` and passes, it is published to the server. Setup, rollback and logs are in [`deploy/README.md`](deploy/README.md).

The plan, the sources of the pilot projects and the measurements are in [`docs/`](docs/plan.md).
