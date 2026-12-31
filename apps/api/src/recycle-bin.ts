import { Router } from 'express'
import type pg from 'pg'
import { recycleBinDays } from '../../../shared/viewer.ts'
import type { DeletedProject } from '../../../shared/viewer.ts'
import { currentUser } from './auth.ts'
import { HttpError } from './http.ts'
import { managerColumn, readProject } from './projects.ts'

const expiry = `p.deleted_at + make_interval(days => ${recycleBinDays})`

/** Deletes for good the projects whose time is over, with their layers, icons, original files and access. */
export async function emptyRecycleBin(pool: pg.Pool) {
  await pool.query(`DELETE FROM projects p WHERE ${expiry} <= now()`)
}

/** The deleted projects. Each account sees the ones it could delete. */
export function createRecycleBinRouter(pool: pg.Pool) {
  const router = Router()

  router.get('/', async (_req, res) => {
    const user = currentUser(res)
    const { rows } = await pool.query<DeletedProject>(
      `SELECT p.slug, p.name, ceil(extract(epoch FROM ${expiry} - now()) / 86400)::int AS "daysLeft"
       FROM projects p WHERE ${expiry} > now() AND ${managerColumn} ORDER BY p.deleted_at DESC, p.slug`,
      [user.id, user.role],
    )
    res.json(rows)
  })

  // It comes back as it was, with the same address and access.
  router.post('/:slug/restore', async (req, res) => {
    const user = currentUser(res)
    const { rows: [project] } = req.params.slug.includes('\0') ? { rows: [] } : await pool.query<{ slug: string }>(
      `UPDATE projects p SET deleted_at = NULL WHERE p.slug = $3 AND ${expiry} > now() AND ${managerColumn} RETURNING p.slug`,
      [user.id, user.role, req.params.slug],
    )
    if (!project) throw new HttpError(404, 'This project is no longer in the recycle bin.')
    res.json(await readProject(pool, user, project.slug))
  })

  return router
}
