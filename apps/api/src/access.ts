import type pg from 'pg'
import { accessLevels } from '../../../shared/viewer.ts'
import type { Access, SessionUser } from '../../../shared/viewer.ts'
import { HttpError } from './http.ts'

/**
 * The only permission rule. Gives 'edit', 'comment', 'view' or NULL for a project `p`.
 * $1 is the account and $2 its role, or NULL when signed out. Edit access only counts with the WebEditor role.
 * Commenting needs the project to be shared with the account: being public is not enough.
 */
export const accessColumn = `CASE WHEN $2 = 'admin' THEN 'edit' ELSE COALESCE((
  SELECT CASE WHEN a.access = 'edit' AND $2 = 'web_editor' THEN 'edit' WHEN $2 IN ('web_editor', 'commentator') THEN 'comment' ELSE 'view' END
  FROM project_access a WHERE a.project_slug = p.slug AND a.user_id = $1
), CASE WHEN p.public THEN 'view' END) END`

/**
 * The projects `p` in the list of an account: the ones it was given, or all of them for an Admin.
 * A public project is not listed to anyone else: it opens only from its link. $1 and $2 are the same as above.
 */
export const listedRule = `($2 = 'admin' OR EXISTS (SELECT 1 FROM project_access a WHERE a.project_slug = p.slug AND a.user_id = $1))`

/** Without access, answers as if the project did not exist: 404, or 401 to people who are signed out. */
export async function requireAccess(
  db: Pick<pg.Pool, 'query'>, user: SessionUser | null, slug: unknown, needed: Access,
): Promise<string> {
  const valid = typeof slug === 'string' && /^[a-z0-9-]{1,80}$/.test(slug)
  const { rows: [project] } = valid
    ? await db.query<{ access: Access | null }>(
      `SELECT ${accessColumn} AS access FROM projects p WHERE p.slug = $3`, [user?.id, user?.role, slug],
    )
    : { rows: [] }
  if (!user && (!project?.access || needed !== 'view')) throw new HttpError(401, 'Sign in to continue.')
  if (!valid || !project?.access) throw new HttpError(404, 'Project not found.')
  if (accessLevels.indexOf(project.access) < accessLevels.indexOf(needed)) throw new HttpError(403, 'You can only view this project.')
  return slug
}
