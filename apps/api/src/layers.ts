import { raw, Router } from 'express'
import type { RequestHandler } from 'express'
import type pg from 'pg'
import type { ImportResult, LayerStyle } from '../../../shared/viewer.ts'
import { requireAccess } from './access.ts'
import { currentUser } from './auth.ts'
import { convert } from './convert.ts'
import type { ImportFormat } from './convert.ts'
import { inTransaction } from './db.ts'
import { asName, asRecord, HttpError } from './http.ts'
import { readProject, slugFor } from './projects.ts'

const formats: Record<string, ImportFormat> = { kml: 'kml', zip: 'shapefile', geojson: 'geojson', json: 'geojson' }
const palette = ['#00a2ff', '#f04452', '#ffb300', '#3ddc84', '#b36bff', '#ff7ac6']

function asFile(value: unknown): { fileName: string; name: string; format: ImportFormat } {
  const fileName = typeof value === 'string' ? value.replace(/\p{Cc}/gu, '').trim().slice(-200) : ''
  const [, name, extension] = /^(.+)\.([^.]+)$/.exec(fileName) ?? []
  const format = extension && Object.hasOwn(formats, extension.toLowerCase()) ? formats[extension.toLowerCase()] : undefined
  if (format) return { fileName, name: name.slice(0, 120), format }
  if (/^(shp|shx|dbf|prj|cpg)$/i.test(extension)) {
    throw new HttpError(422, 'Sube el Shapefile en un ZIP con sus archivos .shp, .shx, .dbf y .prj.')
  }
  throw new HttpError(422, 'Sube un archivo KML, GeoJSON o un Shapefile en ZIP.')
}

function asEpsg(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string' && /^\d{4,6}$/.test(value)) return Number(value)
  throw new HttpError(422, 'Escribe solo el número del código EPSG, por ejemplo 32616.', { needsEpsg: true })
}

function asStyle(value: unknown): LayerStyle {
  const { color, fillOpacity, dashed } = asRecord(value)
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new HttpError(422, 'El color no es válido.')
  if (typeof fillOpacity !== 'number' || !(fillOpacity >= 0 && fillOpacity <= 1)) {
    throw new HttpError(422, 'La opacidad debe estar entre 0 y 1.')
  }
  if (typeof dashed !== 'boolean') throw new HttpError(422, 'Indica si la línea es discontinua.')
  return { color: color.toLowerCase(), fillOpacity, dashed }
}

/** Evita que dos cambios simultáneos dejen posiciones o identificadores repetidos. */
async function lockProject(db: pg.PoolClient, slug: string) {
  const { rowCount } = await db.query('SELECT 1 FROM projects WHERE slug = $1 FOR UPDATE', [slug])
  if (!rowCount) throw new HttpError(404, 'Proyecto no encontrado.')
}

/** Importaciones y cambios de capas. Todo requiere permiso de edición. */
export function createLayersRouter(pool: pg.Pool) {
  const router = Router()

  // El permiso se revisa antes de recibir el archivo.
  const requireEdit: RequestHandler = async (req, res, next) => {
    res.locals.slug = await requireAccess(pool, currentUser(res), req.params.slug, 'edit')
    next()
  }

  router.post('/:slug/imports', requireEdit, raw({ type: () => true, limit: '25mb' }), async (req, res) => {
    const user = currentUser(res)
    const slug: string = res.locals.slug
    const { fileName, name, format } = asFile(req.query.name)
    const epsg = asEpsg(req.query.epsg)
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(422, 'El archivo está vacío.')
    const original = req.body
    const converted = await convert(format, name, original, epsg)

    const result = await inTransaction(pool, async (db): Promise<ImportResult> => {
      await lockProject(db, slug)
      // El permiso pudo retirarse mientras se convertía el archivo.
      await requireAccess(db, user, slug, 'edit')
      const { rows: [{ id: importId }] } = await db.query<{ id: string }>(
        `INSERT INTO imports (project_slug, file_name, format, source_crs, warnings, original, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [slug, fileName, format, converted.crs, JSON.stringify(converted.warnings), original, user.id],
      )
      const { rows } = await db.query<{ id: string }>('SELECT id FROM layers WHERE project_slug = $1', [slug])
      const used = new Set(rows.map(({ id }) => id))
      const existing = used.size
      // Las capas nuevas quedan encima, en el orden del archivo.
      await db.query('UPDATE layers SET position = position + $2 WHERE project_slug = $1', [slug, converted.layers.length])
      const layers = []
      for (const [position, { geojson, color, ...layer }] of converted.layers.entries()) {
        const base = slugFor(layer.name, 'capa')
        let id = base
        for (let suffix = 2; used.has(id); suffix++) id = `${base}-${suffix}`
        used.add(id)
        const style: LayerStyle = {
          color: color ?? palette[(existing + position) % palette.length], fillOpacity: 0.24, dashed: false,
        }
        await db.query(
          `INSERT INTO layers (project_slug, id, name, position, visible, style, geojson, import_id)
           VALUES ($1, $2, $3, $4, true, $5, $6, $7)`,
          [slug, id, layer.name, position, style, geojson, importId],
        )
        layers.push({ id, name: layer.name, features: layer.features, repaired: layer.repaired, skipped: layer.skipped, bounds: layer.bounds })
      }
      return { project: await readProject(db, user, slug), layers, crs: converted.crs, warnings: converted.warnings }
    }).catch((error: unknown) => {
      // jsonb no admite el carácter nulo ni secuencias Unicode incompletas.
      if (error instanceof Error && 'code' in error && ['22P02', '22P05', '22021'].includes(String(error.code))) {
        throw new HttpError(422, 'Los atributos del archivo tienen caracteres que no se pueden guardar.')
      }
      throw error
    })
    res.status(201).json(result)
  })

  router.put('/:slug/layers/order', requireEdit, async (req, res) => {
    const slug: string = res.locals.slug
    const { ids } = asRecord(req.body)
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw new HttpError(422, 'El orden no es válido.')
    const project = await inTransaction(pool, async (db) => {
      await lockProject(db, slug)
      const { rows } = await db.query<{ id: string }>('SELECT id FROM layers WHERE project_slug = $1', [slug])
      const wanted = new Set(ids)
      if (wanted.size !== ids.length || rows.length !== ids.length || !rows.every(({ id }) => wanted.has(id))) {
        throw new HttpError(409, 'Las capas cambiaron mientras tanto. Recarga el proyecto.')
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

  router.patch('/:slug/layers/:id', requireEdit, async (req, res) => {
    const slug: string = res.locals.slug
    const body = asRecord(req.body)
    const name = body.name === undefined ? null : asName(body.name)
    const style = body.style === undefined ? null : asStyle(body.style)
    const visible = body.visible === undefined ? null : body.visible
    if (visible !== null && typeof visible !== 'boolean') throw new HttpError(422, 'La visibilidad no es válida.')
    if (name === null && style === null && visible === null) throw new HttpError(422, 'Indica qué quieres cambiar.')
    const { rowCount } = await pool.query(
      `UPDATE layers SET name = COALESCE($3, name), style = COALESCE($4, style), visible = COALESCE($5, visible)
       WHERE project_slug = $1 AND id = $2`,
      [slug, layerId(req.params.id), name, style, visible],
    )
    if (!rowCount) throw new HttpError(404, 'Esta capa ya no existe en el proyecto.')
    res.json(await readProject(pool, currentUser(res), slug))
  })

  router.delete('/:slug/layers/:id', requireEdit, async (req, res) => {
    const slug: string = res.locals.slug
    const project = await inTransaction(pool, async (db) => {
      await lockProject(db, slug)
      const { rows: [layer] } = await db.query<{ import_id: string | null }>(
        'DELETE FROM layers WHERE project_slug = $1 AND id = $2 RETURNING import_id', [slug, layerId(req.params.id)],
      )
      if (!layer) throw new HttpError(404, 'Esta capa ya no existe en el proyecto.')
      // El original se borra con la última de sus capas.
      await db.query(
        'DELETE FROM imports i WHERE i.id = $1 AND NOT EXISTS (SELECT 1 FROM layers WHERE import_id = i.id)', [layer.import_id],
      )
      return readProject(db, currentUser(res), slug)
    })
    res.json(project)
  })

  return router
}

function layerId(value: unknown): string {
  if (typeof value !== 'string' || value.includes('\0')) throw new HttpError(404, 'Esta capa ya no existe en el proyecto.')
  return value
}
