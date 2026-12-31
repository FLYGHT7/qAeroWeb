import { raw, Router } from 'express'
import type { Request } from 'express'
import type pg from 'pg'
import { maximumIconBytes, maximumIcons } from '../../../shared/viewer.ts'
import type { ProjectIcon } from '../../../shared/viewer.ts'
import { requireView } from './access.ts'
import type { OpensWithPassword } from './access.ts'
import { currentUser, optionalUser } from './auth.ts'
import { inTransaction } from './db.ts'
import { asName, asRecord, asUuid, HttpError } from './http.ts'
import { lockProject, requireEdit } from './layers.ts'
import { readProject } from './projects.ts'

const embeddedImage = /data:image\/(?:png|jpeg|gif|webp);base64,[^"'<>]*/gi

/**
 * The viewer only draws icons as images, and there browsers run no scripts and load nothing external.
 * Refusing those files here is a second barrier, in case someone opens an icon in another way.
 */
function isUnsafe(svg: string): boolean {
  // The text of an embedded image could look like anything.
  const text = svg.replace(embeddedImage, '#')
  return /<!(?:DOCTYPE|ENTITY)/i.test(text)
    || /<(?:[\w.-]+:)?(?:script|foreignObject|iframe|embed|object|audio|video|handler|listener)[\s/>]/i.test(text)
    || /[\s"'/]on[a-z]+\s*=/i.test(text)
    || /href\s*=(?!\s*["']\s*#)/i.test(text)
    || /url\((?!\s*(?:["']|&(?:quot|apos);)?\s*#)/i.test(text)
    || /@import|javascript:/i.test(text)
}

function asSvg(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.isWellFormed() || value.includes('\0')) {
    throw new HttpError(422, { key: '{name} is not an SVG file.', params: { name } })
  }
  if (Buffer.byteLength(value) > maximumIconBytes) {
    throw new HttpError(422, { key: '{name} is larger than {maximum} KB.', params: { name, maximum: maximumIconBytes / 1024 } })
  }
  // Many editors write a DOCTYPE without entities. It does nothing.
  const svg = value.replace(/^\uFEFF/, '').replace(/<!DOCTYPE[^>[]*>/i, '')
  if (isUnsafe(svg)) {
    throw new HttpError(422, { key: '{name} has scripts, entities or links to other files. Save it as a plain SVG.', params: { name } })
  }
  // Only the XML declaration and comments can go before the drawing.
  if (!/^\s*(?:(?:<\?[^>]*>|<!--(?:(?!-->).)*-->)\s*)*<(?:[\w.-]+:)?svg[\s>]/s.test(svg)) {
    throw new HttpError(422, { key: '{name} is not an SVG file.', params: { name } })
  }
  return svg
}

/** The web app sends the JSON as bytes, because together the icons exceed the limit for JSON. */
function asIcons(body: unknown): { name: string; svg: string }[] {
  let content = body
  if (Buffer.isBuffer(body)) {
    try {
      content = JSON.parse(body.toString('utf8'))
    } catch {
      throw new HttpError(400, 'The request is not valid.')
    }
  }
  const { icons } = asRecord(content)
  if (!Array.isArray(icons) || !icons.length) throw new HttpError(422, 'Choose at least one SVG icon.')
  return icons.slice(0, maximumIcons + 1).map((entry) => {
    const { name: input, svg } = asRecord(entry)
    const name = asName(input)
    return { name, svg: asSvg(svg, name) }
  })
}

/** Uploading and deleting needs edit access. Whoever sees the project can read each icon. */
export function createIconsRouter(pool: pg.Pool, enteredBy: (req: Request) => OpensWithPassword) {
  const router = Router()
  const editing = requireEdit(pool)

  router.get('/:slug/icons', editing, async (_req, res) => {
    const { rows } = await pool.query<ProjectIcon & { svg: string }>(
      'SELECT id, name, svg FROM icons WHERE project_slug = $1 ORDER BY name, id', [res.locals.slug],
    )
    res.json(rows)
  })

  // As JSON and not as an SVG document, so that the browser never opens it as a page.
  router.get('/:slug/icons/:id', async (req, res) => {
    const { slug } = await requireView(pool, optionalUser(res), req.params.slug, enteredBy(req))
    const { rows: [icon] } = await pool.query<{ svg: string }>(
      'SELECT svg FROM icons WHERE project_slug = $1 AND id = $2', [slug, asUuid(req.params.id)],
    )
    if (!icon) throw new HttpError(404, 'This icon no longer exists in the project.')
    res.set('Cache-Control', 'private, no-cache').json(icon)
  })

  // All the icons are saved, or none.
  router.post('/:slug/icons', editing, raw({ type: () => true, limit: '1mb' }), async (req, res) => {
    const slug: string = res.locals.slug
    const icons = asIcons(req.body)
    const project = await inTransaction(pool, async (db) => {
      await lockProject(db, slug)
      const { rows: [{ count }] } = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM icons WHERE project_slug = $1', [slug])
      if (count + icons.length > maximumIcons) {
        throw new HttpError(422, { key: 'A project can have up to {maximum} icons.', params: { maximum: maximumIcons } })
      }
      await db.query(
        'INSERT INTO icons (project_slug, name, svg) SELECT $1, * FROM unnest($2::text[], $3::text[])',
        [slug, icons.map(({ name }) => name), icons.map(({ svg }) => svg)],
      )
      return readProject(db, currentUser(res), slug)
    })
    res.status(201).json(project)
  })

  router.delete('/:slug/icons/:id', editing, async (req, res) => {
    const slug: string = res.locals.slug
    const id = asUuid(req.params.id).toLowerCase()
    const project = await inTransaction(pool, async (db) => {
      // Stops a layer from choosing the icon while it is deleted.
      await lockProject(db, slug)
      const { rows: [layer] } = await db.query<{ name: string }>(
        `SELECT name FROM layers WHERE project_slug = $1
           AND (style->>'icon' = $2 OR style->'by'->'colors' @> jsonb_build_array(jsonb_build_object('icon', $2::text)))
         ORDER BY position LIMIT 1`, [slug, `svg:${id}`],
      )
      if (layer) throw new HttpError(409, { key: 'The layer {name} uses this icon. Choose another one for it first.', params: { name: layer.name } })
      const { rowCount } = await db.query('DELETE FROM icons WHERE project_slug = $1 AND id = $2', [slug, id])
      if (!rowCount) throw new HttpError(404, 'This icon no longer exists in the project.')
      return readProject(db, currentUser(res), slug)
    })
    res.json(project)
  })

  return router
}
