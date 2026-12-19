import { Router } from 'express'
import type pg from 'pg'
import type { Access, Bounds, LayerSummary, ProjectMember, ProjectSummary, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { accessColumn, requireAccess } from './access.ts'
import { currentUser, requireRole } from './auth.ts'
import { inTransaction } from './db.ts'
import { asName, asRecord, asUuid, HttpError, normalizeEmail } from './http.ts'

type Database = Pick<pg.Pool, 'query'>

function asBounds(value: unknown): Bounds {
  if (Array.isArray(value) && value.length === 4 && value.every(Number.isFinite)) {
    const [west, south, east, north] = value as Bounds
    if (west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90) {
      return [west, south, east, north]
    }
  }
  throw new HttpError(422, 'El encuadre no es válido.')
}

function slugFor(name: string): string {
  const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '')
  return slug || 'proyecto'
}

async function readProject(db: Database, user: SessionUser, slug: string): Promise<ViewerProject> {
  const { rows: [project] } = await db.query<Omit<ViewerProject, 'layers'>>(
    `SELECT p.slug, p.name, ${accessColumn} AS access, p.bounds FROM projects p WHERE p.slug = $3`,
    [user.id, user.role, slug],
  )
  if (!project?.access) throw new HttpError(404, 'Proyecto no encontrado.')
  const { rows: layers } = await db.query<LayerSummary>(
    'SELECT id, name, visible, style FROM layers WHERE project_slug = $1 ORDER BY position, id', [slug],
  )
  return { ...project, layers }
}

export function createProjectsRouter(pool: pg.Pool) {
  const router = Router()

  router.get('/', async (_req, res) => {
    const user = currentUser(res)
    const { rows } = await pool.query<ProjectSummary>(
      `SELECT * FROM (SELECT p.slug, p.name, ${accessColumn} AS access FROM projects p) listed
       WHERE access IS NOT NULL ORDER BY name, slug`,
      [user.id, user.role],
    )
    res.json(rows)
  })

  router.post('/', requireRole('admin', 'web_editor'), async (req, res) => {
    const user = currentUser(res)
    const body = asRecord(req.body)
    const name = asName(body.name)
    const bounds = asBounds(body.bounds)
    const project = await inTransaction(pool, async (db) => {
      const base = slugFor(name)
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
    const user = currentUser(res)
    res.json(await readProject(pool, user, await requireAccess(pool, user, req.params.slug, 'view')))
  })

  router.patch('/:slug', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'edit')
    const body = asRecord(req.body)
    const name = body.name === undefined ? null : asName(body.name)
    const bounds = body.bounds === undefined ? null : asBounds(body.bounds)
    const visible = body.visible === undefined ? [] : Object.entries(asRecord(body.visible))
    if (!name && !bounds && !visible.length) throw new HttpError(422, 'Indica qué quieres cambiar.')
    const project = await inTransaction(pool, async (db) => {
      await db.query(
        'UPDATE projects SET name = COALESCE($2, name), bounds = COALESCE($3, bounds) WHERE slug = $1', [slug, name, bounds],
      )
      for (const [id, value] of visible) {
        if (typeof value !== 'boolean' || id.includes('\0')) throw new HttpError(422, 'La visibilidad de las capas no es válida.')
        const { rowCount } = await db.query(
          'UPDATE layers SET visible = $3 WHERE project_slug = $1 AND id = $2', [slug, id, value],
        )
        if (!rowCount) throw new HttpError(422, 'Una de las capas ya no existe en este proyecto.')
      }
      return readProject(db, user, slug)
    })
    res.json(project)
  })

  router.get('/:slug/layers/:id/geojson', async (req, res) => {
    const slug = await requireAccess(pool, currentUser(res), req.params.slug, 'view')
    const { rows: [layer] } = req.params.id.includes('\0') ? { rows: [] } : await pool.query<{ geojson: string }>(
      'SELECT geojson::text AS geojson FROM layers WHERE project_slug = $1 AND id = $2', [slug, req.params.id],
    )
    if (!layer) throw new HttpError(404, 'Capa no encontrada en este proyecto.')
    // El navegador puede conservar la copia, pero la API revisa el permiso antes de cada uso.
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
    if (!email) throw new HttpError(422, 'Escribe un correo válido.')
    if (access !== 'view' && access !== 'edit') throw new HttpError(422, 'Indica un acceso válido.')
    if (access === 'edit' && user.role !== 'admin') throw new HttpError(403, 'Solo Admin puede asignar editores.')
    const role = access === 'edit' ? 'web_editor' : 'viewer'
    const member = await inTransaction(pool, async (db) => {
      const { rows: [account] } = await db.query<Omit<ProjectMember, 'access'>>(
        'SELECT id, name, email FROM users WHERE email = $1 AND role = $2 AND active FOR SHARE', [email, role],
      )
      if (!account) {
        throw new HttpError(404, `No hay una cuenta ${access === 'edit' ? 'WebEditor' : 'Viewer'} activa con ese correo.`)
      }
      await db.query(
        `INSERT INTO project_access (project_slug, user_id, access) VALUES ($1, $2, $3)
         ON CONFLICT (project_slug, user_id) DO UPDATE SET access = EXCLUDED.access`,
        [slug, account.id, access],
      )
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
      if (!member) throw new HttpError(404, 'Esa cuenta ya no tiene acceso.')
      if (member.access === 'edit' && user.role !== 'admin') throw new HttpError(403, 'Solo Admin puede retirar editores.')
      await db.query('DELETE FROM project_access WHERE project_slug = $1 AND user_id = $2', [slug, userId])
    })
    res.sendStatus(204)
  })

  return router
}
