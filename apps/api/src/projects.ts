import { Router } from 'express'
import type { Request } from 'express'
import type pg from 'pg'
import type { Access, Bounds, LayerGroup, LayerSummary, ProjectIcon, ProjectMember, ProjectSummary, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { accessColumn, listedRule, requireAccess, requireView } from './access.ts'
import type { OpensWithPassword } from './access.ts'
import { passwordHash } from './password.ts'
import { asMapPassword } from './project-password.ts'
import { currentUser, optionalUser, requireRole } from './auth.ts'
import { inTransaction } from './db.ts'
import { asBasemap, asColor, asName, asRecord, asUuid, HttpError, normalizeEmail } from './http.ts'

type Database = Pick<pg.Pool, 'query'>

function asBounds(value: unknown): Bounds {
  if (Array.isArray(value) && value.length === 4 && value.every(Number.isFinite)) {
    const [west, south, east, north] = value as Bounds
    if (west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90) {
      return [west, south, east, north]
    }
  }
  throw new HttpError(422, 'The map view is not valid.')
}

function asNotice(value: unknown): string {
  const notice = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : undefined
  if (notice === undefined || notice.length > 2000 || notice.includes('\0') || !notice.isWellFormed()) {
    throw new HttpError(422, 'The notice can have up to 2000 characters.')
  }
  return notice
}

export function slugFor(name: string, fallback: string): string {
  const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '')
  return slug || fallback
}

/** Only an Admin and the project creator can delete it, make it public or give it a password. Other editors had it shared with them. $1 is the account and $2 its role. */
export const managerColumn = `($2 = 'admin' OR ($2 = 'web_editor' AND p.created_by = $1 AND EXISTS (
  SELECT 1 FROM project_access a WHERE a.project_slug = p.slug AND a.user_id = $1 AND a.access = 'edit'
))) IS TRUE`

/** `opened` is the access of whoever has none in their account but entered the password. */
export async function readProject(db: Database, user: SessionUser | null, slug: string, opened: Access | null = null): Promise<ViewerProject> {
  const { rows: [project] } = await db.query<Omit<ViewerProject, 'layers' | 'groups' | 'icons'>>(
    `SELECT p.slug, p.name, ${accessColumn} AS access, ${managerColumn} AS "canManage", p.public, p.view_password IS NOT NULL AS "hasPassword", p.bounds,
       CASE WHEN p.notice_shown OR ${accessColumn} = 'edit' THEN p.notice ELSE '' END AS notice, p.notice_shown AS "noticeShown",
       p.basemap, p.background, p.selection_color AS "selectionColor"
     FROM projects p WHERE p.slug = $3`,
    [user?.id, user?.role, slug],
  )
  const access = project?.access ?? opened
  if (!project || !access) throw new HttpError(404, 'Project not found.')
  const { rows: layers } = await db.query<LayerSummary>(
    'SELECT id, name, visible, style, shapes, hidden_fields AS "hiddenFields", table_shown AS "table", group_id AS "group" FROM layers WHERE project_slug = $1 ORDER BY position, id', [slug],
  )
  const { rows: groups } = await db.query<LayerGroup>('SELECT id, name FROM layer_groups WHERE project_slug = $1 ORDER BY name, id', [slug])
  const { rows: icons } = await db.query<ProjectIcon>('SELECT id, name FROM icons WHERE project_slug = $1 ORDER BY name, id', [slug])
  return { ...project, access, layers, groups, icons }
}

export function createProjectsRouter(pool: pg.Pool, enteredBy: (req: Request) => OpensWithPassword) {
  const router = Router()

  router.get('/', async (_req, res) => {
    const user = optionalUser(res)
    const { rows } = await pool.query<ProjectSummary>(
      `SELECT p.slug, p.name, ${accessColumn} AS access FROM projects p WHERE ${listedRule} ORDER BY p.name, p.slug`,
      [user?.id, user?.role],
    )
    res.json(rows)
  })

  router.post('/', requireRole('admin', 'web_editor'), async (req, res) => {
    const user = currentUser(res)
    const body = asRecord(req.body)
    const name = asName(body.name)
    const bounds = asBounds(body.bounds)
    const project = await inTransaction(pool, async (db) => {
      const base = slugFor(name, 'proyecto')
      let slug = base
      for (let suffix = 2; ; suffix++) {
        const { rowCount } = await db.query(
          'INSERT INTO projects (slug, name, bounds, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT (slug) DO NOTHING',
          [slug, name, bounds, user.id],
        )
        if (rowCount) break
        slug = `${base}-${suffix}`
      }
      if (user.role === 'web_editor') {
        await db.query("INSERT INTO project_access (project_slug, user_id, access) VALUES ($1, $2, 'edit')", [slug, user.id])
      }
      return readProject(db, user, slug)
    })
    res.status(201).json(project)
  })

  router.get('/:slug', async (req, res) => {
    const user = optionalUser(res)
    const { slug, access } = await requireView(pool, user, req.params.slug, enteredBy(req))
    res.json(await readProject(pool, user, slug, access))
  })

  router.patch('/:slug', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'edit')
    const body = asRecord(req.body)
    const name = body.name === undefined ? null : asName(body.name)
    const bounds = body.bounds === undefined ? null : asBounds(body.bounds)
    const notice = body.notice === undefined ? null : asNotice(body.notice)
    const noticeShown = body.noticeShown === undefined ? null : body.noticeShown
    if (noticeShown !== null && typeof noticeShown !== 'boolean') throw new HttpError(422, 'Say whether the notice is shown.')
    const open = body.public === undefined ? null : body.public
    if (open !== null && typeof open !== 'boolean') throw new HttpError(422, 'Say whether the project is public.')
    // Null removes it. With a password the project is not public, and a public one has no password.
    const password = body.password === undefined || body.password === null ? null : asMapPassword(body.password)
    if (open && password) throw new HttpError(422, 'A public project does not need a password.')
    const sharing = open !== null || body.password !== undefined
    const basemap = body.basemap === undefined ? null : asBasemap(body.basemap)
    const background = body.background === undefined ? null : asColor(body.background)
    const selectionColor = body.selectionColor === undefined ? null : asColor(body.selectionColor)
    if (!sharing && [name, bounds, notice, noticeShown, basemap, background, selectionColor].every((change) => change === null)) throw new HttpError(422, 'Say what you want to change.')
    const { rowCount } = await pool.query(
      `UPDATE projects p SET name = COALESCE($4, name), bounds = COALESCE($5, bounds), notice = COALESCE($6, notice), public = COALESCE($7, public) AND $11::text IS NULL,
         view_password = CASE WHEN $7 THEN NULL WHEN $12 THEN $11 ELSE view_password END,
         notice_shown = COALESCE($8, notice_shown), basemap = COALESCE($9, basemap), background = COALESCE($10, background),
         selection_color = COALESCE($14, selection_color)
       WHERE p.slug = $3 AND (NOT $13 OR ${managerColumn})`,
      [user.id, user.role, slug, name, bounds, notice, open, noticeShown, basemap, background, password && await passwordHash(password), body.password !== undefined, sharing, selectionColor],
    )
    if (!rowCount) throw new HttpError(403, 'Only an Admin or the project creator can change who can open the link.')
    res.json(await readProject(pool, user, slug))
  })

  router.delete('/:slug', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'edit')
    // It goes to the recycle bin, with everything it has.
    const { rowCount } = await pool.query(`UPDATE projects p SET deleted_at = now() WHERE p.slug = $3 AND ${managerColumn}`, [user.id, user.role, slug])
    if (!rowCount) throw new HttpError(403, 'Only an Admin or the project creator can delete it.')
    res.sendStatus(204)
  })

  router.get('/:slug/layers/:id/geojson', async (req, res) => {
    const { slug } = await requireView(pool, optionalUser(res), req.params.slug, enteredBy(req))
    const { rows: [layer] } = req.params.id.includes('\0') ? { rows: [] } : await pool.query<{ geojson: string }>(
      'SELECT geojson::text AS geojson FROM layers WHERE project_slug = $1 AND id = $2', [slug, req.params.id],
    )
    if (!layer) throw new HttpError(404, 'Layer not found in this project.')
    // The browser may keep a copy, but the API checks access before each use.
    res.set('Cache-Control', 'private, no-cache').type('application/geo+json').send(layer.geojson)
  })

  router.get('/:slug/access', async (req, res) => {
    const slug = await requireAccess(pool, currentUser(res), req.params.slug, 'edit')
    const { rows } = await pool.query<ProjectMember>(
      `SELECT u.id, u.name, u.email, a.access FROM project_access a JOIN users u ON u.id = a.user_id
       WHERE a.project_slug = $1 ORDER BY a.access, u.name, u.email`,
      [slug],
    )
    res.json(rows)
  })

  router.post('/:slug/access', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'edit')
    const { email: input, access } = asRecord(req.body)
    const email = normalizeEmail(input)
    if (!email) throw new HttpError(422, 'Enter a valid email.')
    if (access !== 'view' && access !== 'edit') throw new HttpError(422, 'Choose a valid access level.')
    if (access === 'edit' && user.role !== 'admin') throw new HttpError(403, 'Only an Admin can assign editors.')
    // A WebEditor can view other people's projects. Editing is still only for that role.
    const roles = access === 'edit' ? ['web_editor'] : ['web_editor', 'commentator', 'viewer']
    const member = await inTransaction(pool, async (db) => {
      const { rows: [account] } = await db.query<Omit<ProjectMember, 'access'>>(
        'SELECT id, name, email FROM users WHERE email = $1 AND role = ANY($2) AND active FOR SHARE', [email, roles],
      )
      if (!account) {
        throw new HttpError(404, access === 'edit' ? 'There is no active WebEditor account with that email.' : 'There is no active account with that email.')
      }
      const { rowCount } = await db.query(
        `INSERT INTO project_access (project_slug, user_id, access) VALUES ($1, $2, $3)
         ON CONFLICT (project_slug, user_id) DO UPDATE SET access = EXCLUDED.access
         WHERE $4 OR project_access.access = 'view'`,
        [slug, account.id, access, user.role === 'admin'],
      )
      // Sharing never takes edit access away from anyone, yourself included.
      if (!rowCount) throw new HttpError(409, 'That account can already edit this project.')
      return { ...account, access } satisfies ProjectMember
    })
    res.json(member)
  })

  router.delete('/:slug/access/:userId', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'edit')
    const userId = asUuid(req.params.userId)
    await inTransaction(pool, async (db) => {
      const { rows: [member] } = await db.query<{ access: Access }>(
        'SELECT access FROM project_access WHERE project_slug = $1 AND user_id = $2 FOR UPDATE', [slug, userId],
      )
      if (!member) throw new HttpError(404, 'That account no longer has access.')
      if (member.access === 'edit' && user.role !== 'admin') throw new HttpError(403, 'Only an Admin can remove editors.')
      await db.query('DELETE FROM project_access WHERE project_slug = $1 AND user_id = $2', [slug, userId])
    })
    res.sendStatus(204)
  })

  return router
}
