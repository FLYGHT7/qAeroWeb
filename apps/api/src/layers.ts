import { raw, Router } from 'express'
import type { RequestHandler } from 'express'
import type pg from 'pg'
import { customIconId, halos, isChartIcon, isCustomIcon, labelFonts, labelSize, layerIcons, lineWidth, outlines } from '../../../shared/viewer.ts'
import type { ImportResult, LayerField, LayerLabel, LayerStyle, MarkerIcon, Regroup, ValueColor } from '../../../shared/viewer.ts'
import { requireAccess } from './access.ts'
import { currentUser } from './auth.ts'
import { convert } from './convert.ts'
import type { ImportFormat } from './convert.ts'
import { inTransaction } from './db.ts'
import { asColor, asName, asRecord, HttpError } from './http.ts'
import { languageOf, translate } from './messages.ts'
import { readProject, slugFor } from './projects.ts'

const formats: Record<string, ImportFormat> = { kml: 'kml', kmz: 'kml', zip: 'shapefile', geojson: 'geojson', json: 'geojson' }
const palette = ['#00a2ff', '#f04452', '#ffb300', '#3ddc84', '#b36bff', '#ff7ac6']

function asFile(value: unknown): { fileName: string; name: string; format: ImportFormat } {
  const fileName = typeof value === 'string' ? value.replace(/\p{Cc}/gu, '').trim().slice(-200) : ''
  const [, name, extension] = /^(.+)\.([^.]+)$/.exec(fileName) ?? []
  const format = extension && Object.hasOwn(formats, extension.toLowerCase()) ? formats[extension.toLowerCase()] : undefined
  if (format) return { fileName, name: name.slice(0, 120), format }
  if (/^(shp|shx|dbf|prj|cpg)$/i.test(extension)) {
    throw new HttpError(422, 'Upload the Shapefile as a ZIP with its .shp, .shx, .dbf and .prj files.')
  }
  throw new HttpError(422, 'Upload a KML, KMZ or GeoJSON file, or a zipped Shapefile.')
}

function asEpsg(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string' && /^\d{4,6}$/.test(value)) return Number(value)
  throw new HttpError(422, 'Enter only the number of the EPSG code, for example 32616.', { needsEpsg: true })
}

const maximumColors = 20
const maximumText = 200

/** Text that jsonb can store. */
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= maximumText && !value.includes('\0') && value.isWellFormed()

function asIcon(value: unknown): MarkerIcon | undefined {
  if (value === undefined) return undefined
  const icon = isCustomIcon(value) || isChartIcon(value) ? value : layerIcons.find((entry) => entry === value)
  if (!icon) throw new HttpError(422, 'The icon is not valid.')
  return icon
}

/** The icon of the layer and the ones of its values. */
const iconsOf = ({ icon, by }: Pick<LayerStyle, 'icon' | 'by'>) => [icon, ...(by?.colors ?? []).map((entry) => entry.icon)]

function asValueColors(value: unknown): LayerStyle['by'] {
  const { field, colors } = asRecord(value)
  if (!isText(field)) throw new HttpError(422, 'Choose the attribute that colors the layer.')
  if (!Array.isArray(colors) || !colors.length || colors.length > maximumColors) {
    throw new HttpError(422, {
      key: 'Provide between 1 and {maximum} values with their color.', params: { maximum: maximumColors },
    })
  }
  const entries = colors.map((entry): ValueColor => {
    const { value, color, label: input = '', icon: symbol } = asRecord(entry)
    if (!isText(value)) throw new HttpError(422, 'An attribute value is not valid.')
    const label = typeof input === 'string' ? input.trim() : input
    if (label !== '' && !isText(label)) throw new HttpError(422, {
        key: 'Legend texts can have up to {maximum} characters.', params: { maximum: maximumText },
      })
    const icon = asIcon(symbol)
    return { value, color: asColor(color), ...(label && { label }), ...(icon && { icon }) }
  })
  if (new Set(entries.map(({ value }) => value)).size !== entries.length) {
    throw new HttpError(422, 'An attribute value is repeated.')
  }
  return { field, colors: entries }
}

function asLabel(value: unknown): LayerLabel {
  const { field, font: family, size, color, halo: border, haloColor } = asRecord(value)
  if (!isText(field)) throw new HttpError(422, 'Choose the attribute for the labels.')
  const font = labelFonts.find((entry) => entry === family)
  if (!font) throw new HttpError(422, 'The font is not valid.')
  if (typeof size !== 'number' || !Number.isInteger(size) || size < labelSize.minimum || size > labelSize.maximum) {
    throw new HttpError(422, { key: 'The text size must be between {minimum} and {maximum}.', params: labelSize })
  }
  const halo = halos.find((entry) => entry === border)
  if (!halo) throw new HttpError(422, 'The halo is not valid.')
  return { field, font, size, color: asColor(color), halo, haloColor: asColor(haloColor) }
}

const maximumFields = 500

function asFields(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > maximumFields
    || !value.every((name) => typeof name === 'string' && !name.includes('\0') && name.isWellFormed())) {
    throw new HttpError(422, 'The list of attributes is not valid.')
  }
  return [...new Set<string>(value)]
}

function asStyle(value: unknown): LayerStyle {
  const { color: input, fillOpacity, outline: border, lineWidth: width, icon: symbol, iconOutline, by: values, label } = asRecord(value)
  const color = asColor(input)
  if (typeof fillOpacity !== 'number' || !(fillOpacity >= 0 && fillOpacity <= 1)) {
    throw new HttpError(422, 'Opacity must be between 0 and 1.')
  }
  const outline = outlines.find((entry) => entry === border)
  if (!outline) throw new HttpError(422, 'The outline is not valid.')
  if (width !== undefined && !(typeof width === 'number' && width >= lineWidth.minimum && width <= lineWidth.maximum)) {
    throw new HttpError(422, {
      key: 'The line thickness must be between {minimum} and {maximum} pixels.', params: { minimum: lineWidth.minimum, maximum: lineWidth.maximum },
    })
  }
  const icon = asIcon(symbol)
  const by = values === undefined ? undefined : asValueColors(values)
  const drawn = iconsOf({ icon, by }).some((entry) => isCustomIcon(entry) || isChartIcon(entry))
  return {
    color, fillOpacity, outline, ...(width !== undefined && { lineWidth: width }), ...(icon && { icon }),
    ...(drawn && iconOutline !== undefined && { iconOutline: asColor(iconOutline) }),
    ...(by && { by }),
    ...(label !== undefined && { label: asLabel(label) }),
  }
}

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string' && !id.includes('\0'))

function asRegroup(value: unknown): Regroup {
  const { layers, to, name } = asRecord(value)
  if (!isIds(layers) || !layers.length) throw new HttpError(422, 'Choose at least one layer.')
  if (name !== undefined) return { layers, name: asName(name) }
  if (to !== null && typeof to !== 'string') throw new HttpError(422, 'The group is not valid.')
  return { layers, to }
}

/** Without layers left, the group they were in goes away. */
async function regroup(db: pg.PoolClient, slug: string, change: Regroup) {
  const { rows: [group] } = 'name' in change
    ? await db.query<{ id: string }>('INSERT INTO layer_groups (project_slug, name) VALUES ($1, $2) RETURNING id', [slug, change.name])
    : await db.query<{ id: string }>('SELECT id FROM layer_groups WHERE project_slug = $1 AND id::text = $2', [slug, change.to])
  const missing = 'to' in change && change.to !== null && !group
  const { rowCount } = await db.query(
    'UPDATE layers SET group_id = $3 WHERE project_slug = $1 AND id = ANY($2)', [slug, change.layers, group?.id ?? null],
  )
  if (missing || rowCount !== change.layers.length) throw new HttpError(409, 'The layers changed in the meantime. Reload the project.')
  await db.query(
    'DELETE FROM layer_groups g WHERE g.project_slug = $1 AND NOT EXISTS (SELECT 1 FROM layers WHERE group_id = g.id)', [slug],
  )
}

/** Stops two simultaneous changes from leaving repeated positions or ids. */
export async function lockProject(db: pg.PoolClient, slug: string) {
  const { rowCount } = await db.query('SELECT 1 FROM projects WHERE slug = $1 AND deleted_at IS NULL FOR UPDATE', [slug])
  if (!rowCount) throw new HttpError(404, 'Project not found.')
}

/** Leaves the project in `res.locals.slug`. It goes before the body, to check access before receiving a file. */
export const requireEdit = (pool: pg.Pool): RequestHandler => async (req, res, next) => {
  res.locals.slug = await requireAccess(pool, currentUser(res), req.params.slug, 'edit')
  next()
}

/** Imports and layer changes. Everything needs edit access. */
export function createLayersRouter(pool: pg.Pool) {
  const router = Router()
  const editing = requireEdit(pool)

  router.post('/:slug/imports', editing, raw({ type: () => true, limit: '25mb' }), async (req, res) => {
    const user = currentUser(res)
    const language = languageOf(req)
    const slug: string = res.locals.slug
    const { fileName, name, format } = asFile(req.query.name)
    const epsg = asEpsg(req.query.epsg)
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(422, 'The file is empty.')
    const original = req.body
    const converted = await convert(format, name, original, epsg)

    const result = await inTransaction(pool, async (db): Promise<ImportResult> => {
      await lockProject(db, slug)
      // Access may have been removed while the file was being converted.
      await requireAccess(db, user, slug, 'edit')
      const { rows: [{ id: importId }] } = await db.query<{ id: string }>(
        `INSERT INTO imports (project_slug, file_name, format, source_crs, warnings, original, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [slug, fileName, format, converted.crs, JSON.stringify(converted.warnings.map((warning) => translate(warning, 'en'))), original, user.id],
      )
      const { rows } = await db.query<{ id: string }>('SELECT id FROM layers WHERE project_slug = $1', [slug])
      const used = new Set(rows.map(({ id }) => id))
      const existing = used.size
      // New layers go on top, in the order of the file.
      await db.query('UPDATE layers SET position = position + $2 WHERE project_slug = $1', [slug, converted.layers.length])
      let groupId: string | null = null
      if (converted.layers.length > 1) {
        const { rows: [group] } = await db.query<{ id: string }>(
          'INSERT INTO layer_groups (project_slug, name) VALUES ($1, $2) RETURNING id', [slug, name],
        )
        groupId = group.id
      }
      const layers = []
      for (const [position, { geojson, color, ...layer }] of converted.layers.entries()) {
        const base = slugFor(layer.name, 'layer')
        let id = base
        for (let suffix = 2; used.has(id); suffix++) id = `${base}-${suffix}`
        used.add(id)
        const style: LayerStyle = {
          color: color ?? palette[(existing + position) % palette.length], fillOpacity: 0.24, outline: 'none',
        }
        await db.query(
          `INSERT INTO layers (project_slug, id, name, position, visible, style, geojson, import_id, group_id)
           VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8)`,
          [slug, id, layer.name, position, style, geojson, importId, groupId],
        )
        layers.push({ id, name: layer.name, features: layer.features, repaired: layer.repaired, skipped: layer.skipped, bounds: layer.bounds })
      }
      return { project: await readProject(db, user, slug), layers, crs: converted.crs, warnings: converted.warnings.map((warning) => translate(warning, language)) }
    }).catch((error: unknown) => {
      // jsonb does not accept the null character or incomplete Unicode sequences.
      if (error instanceof Error && 'code' in error && ['22P02', '22P05', '22021'].includes(String(error.code))) {
        throw new HttpError(422, 'The file has attributes with characters that cannot be stored.')
      }
      throw error
    })
    res.status(201).json(result)
  })

  router.put('/:slug/layers/order', editing, async (req, res) => {
    const slug: string = res.locals.slug
    const { ids, group: change } = asRecord(req.body)
    if (!isIds(ids)) throw new HttpError(422, 'The order is not valid.')
    const moving = change === undefined ? null : asRegroup(change)
    const project = await inTransaction(pool, async (db) => {
      await lockProject(db, slug)
      if (moving) await regroup(db, slug, moving)
      const { rows } = await db.query<{ id: string; group: string | null }>(
        'SELECT id, group_id AS "group" FROM layers WHERE project_slug = $1', [slug],
      )
      const wanted = new Set(ids)
      const groups = new Map(rows.map(({ id, group }) => [id, group]))
      // A page opened before the import does not know about the group, and could split it.
      const splits = ids.some((id, index) => groups.get(id) && groups.get(id) !== groups.get(ids[index - 1])
        && ids.slice(0, index).some((other) => groups.get(other) === groups.get(id)))
      if (wanted.size !== ids.length || rows.length !== ids.length || !rows.every(({ id }) => wanted.has(id)) || splits) {
        throw new HttpError(409, 'The layers changed in the meantime. Reload the project.')
      }
      await db.query(
        `UPDATE layers l SET position = o.position - 1
         FROM unnest($2::text[]) WITH ORDINALITY AS o (id, position)
         WHERE l.project_slug = $1 AND l.id = o.id`,
        [slug, ids],
      )
      return readProject(db, currentUser(res), slug)
    })
    res.json(project)
  })

  router.patch('/:slug/groups/:id', editing, async (req, res) => {
    const slug: string = res.locals.slug
    const name = asName(asRecord(req.body).name)
    const { id } = req.params
    const { rowCount } = String(id).includes('\0') ? { rowCount: 0 }
      : await pool.query('UPDATE layer_groups SET name = $3 WHERE project_slug = $1 AND id::text = $2', [slug, id, name])
    if (!rowCount) throw new HttpError(404, 'This group no longer exists in the project.')
    res.json(await readProject(pool, currentUser(res), slug))
  })

  router.get('/:slug/layers/:id/fields', editing, async (req, res) => {
    const slug: string = res.locals.slug
    const id = layerId(req.params.id)
    const { rowCount } = await pool.query('SELECT 1 FROM layers WHERE project_slug = $1 AND id = $2', [slug, id])
    if (!rowCount) throw new HttpError(404, 'This layer no longer exists in the project.')
    // trim_scale writes numbers as JavaScript does: 5.0 is "5". Attributes with long texts are no use for classifying.
    const { rows } = await pool.query<LayerField>(
      `WITH entries AS (
         SELECT p.key AS name, CASE jsonb_typeof(p.value)
           WHEN 'number' THEN trim_scale((p.value #>> '{}')::numeric)::text ELSE p.value #>> '{}' END AS value
         FROM layers l
         CROSS JOIN LATERAL jsonb_array_elements(l.geojson->'features') AS f (feature)
         CROSS JOIN LATERAL jsonb_each(CASE jsonb_typeof(f.feature->'properties')
           WHEN 'object' THEN f.feature->'properties' ELSE '{}' END) AS p
         WHERE l.project_slug = $1 AND l.id = $2 AND jsonb_typeof(p.value) IN ('string', 'number', 'boolean')
       ), ranked AS (
         SELECT name, value, count(*)::int AS features,
           row_number() OVER (PARTITION BY name ORDER BY count(*) DESC, value) AS place,
           (count(*) OVER (PARTITION BY name))::int AS total,
           max(length(value)) OVER (PARTITION BY name) AS longest
         FROM entries WHERE value <> '' GROUP BY name, value
       )
       SELECT name, total, json_agg(json_build_object('value', value, 'features', features) ORDER BY place) AS values
       FROM ranked WHERE place <= $3 AND longest <= $4 AND length(name) BETWEEN 1 AND $4
       GROUP BY name, total ORDER BY name`,
      [slug, id, maximumColors, maximumText],
    )
    res.json(rows)
  })

  /** The names of all its attributes, in the order they are shown. */
  router.get('/:slug/layers/:id/attributes', editing, async (req, res) => {
    const { rows: [layer] } = await pool.query<{ names: string[] }>(
      `SELECT ARRAY(
         SELECT name FROM jsonb_array_elements(l.geojson->'features') AS f (feature)
         CROSS JOIN LATERAL jsonb_object_keys(CASE jsonb_typeof(f.feature->'properties')
           WHEN 'object' THEN f.feature->'properties' ELSE '{}' END) AS name
         GROUP BY name ORDER BY octet_length(name), name COLLATE "C"
       ) AS names FROM layers l WHERE l.project_slug = $1 AND l.id = $2`,
      [res.locals.slug, layerId(req.params.id)],
    )
    if (!layer) throw new HttpError(404, 'This layer no longer exists in the project.')
    res.json(layer.names)
  })

  router.patch('/:slug/layers/:id', editing, async (req, res) => {
    const slug: string = res.locals.slug
    const body = asRecord(req.body)
    const name = body.name === undefined ? null : asName(body.name)
    const style = body.style === undefined ? null : asStyle(body.style)
    const visible = body.visible === undefined ? null : body.visible
    if (visible !== null && typeof visible !== 'boolean') throw new HttpError(422, 'The visibility is not valid.')
    const hiddenFields = body.hiddenFields === undefined ? null : asFields(body.hiddenFields)
    const table = body.table === undefined ? null : body.table
    if (table !== null && typeof table !== 'boolean') throw new HttpError(422, 'Say whether the attribute table is shown.')
    if ([name, style, visible, hiddenFields, table].every((change) => change === null)) throw new HttpError(422, 'Say what you want to change.')
    const icons = [...new Set((style ? iconsOf(style) : []).map(customIconId).filter((id) => id !== undefined))]
    const project = await inTransaction(pool, async (db) => {
      if (icons.length) {
        // Stops the icons from being deleted while the layer chooses them.
        await lockProject(db, slug)
        const { rowCount } = await db.query('SELECT 1 FROM icons WHERE project_slug = $1 AND id = ANY($2::uuid[])', [slug, icons])
        if (rowCount !== icons.length) throw new HttpError(422, 'This icon no longer exists in the project.')
      }
      const { rowCount } = await db.query(
        `UPDATE layers SET name = COALESCE($3, name), style = COALESCE($4, style), visible = COALESCE($5, visible),
           hidden_fields = COALESCE($6, hidden_fields), table_shown = COALESCE($7, table_shown)
         WHERE project_slug = $1 AND id = $2`,
        [slug, layerId(req.params.id), name, style, visible, hiddenFields, table],
      )
      if (!rowCount) throw new HttpError(404, 'This layer no longer exists in the project.')
      return readProject(db, currentUser(res), slug)
    })
    res.json(project)
  })

  router.delete('/:slug/layers/:id', editing, async (req, res) => {
    const slug: string = res.locals.slug
    const project = await inTransaction(pool, async (db) => {
      await lockProject(db, slug)
      const { rows: [layer] } = await db.query<{ import_id: string | null; group_id: string | null }>(
        'DELETE FROM layers WHERE project_slug = $1 AND id = $2 RETURNING import_id, group_id', [slug, layerId(req.params.id)],
      )
      if (!layer) throw new HttpError(404, 'This layer no longer exists in the project.')
      // The original and the group are deleted with the last of their layers.
      await db.query(
        'DELETE FROM imports i WHERE i.id = $1 AND NOT EXISTS (SELECT 1 FROM layers WHERE import_id = i.id)', [layer.import_id],
      )
      await db.query(
        'DELETE FROM layer_groups g WHERE g.id = $1 AND NOT EXISTS (SELECT 1 FROM layers WHERE group_id = g.id)', [layer.group_id],
      )
      return readProject(db, currentUser(res), slug)
    })
    res.json(project)
  })

  return router
}

function layerId(value: unknown): string {
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(404, 'This layer no longer exists in the project.')
  return value
}
