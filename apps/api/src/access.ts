import type pg from 'pg'
import type { Access, SessionUser } from '../../../shared/viewer.ts'
import { HttpError } from './http.ts'

/**
 * Única regla de permisos. Da 'edit', 'view' o NULL para un proyecto `p`.
 * $1 es la cuenta y $2 su rol, o NULL sin iniciar sesión. Un permiso de edición solo vale con el rol WebEditor.
 */
export const accessColumn = `CASE WHEN $2 = 'admin' THEN 'edit' ELSE COALESCE((
  SELECT CASE WHEN a.access = 'edit' AND $2 = 'web_editor' THEN 'edit' ELSE 'view' END
  FROM project_access a WHERE a.project_slug = p.slug AND a.user_id = $1
), CASE WHEN p.public THEN 'view' END) END`

/** Sin acceso responde igual que si el proyecto no existiera: 404, o 401 a quien no ha iniciado sesión. */
export async function requireAccess(
  db: Pick<pg.Pool, 'query'>, user: SessionUser | null, slug: unknown, needed: Access,
): Promise<string> {
  const valid = typeof slug === 'string' && /^[a-z0-9-]{1,80}$/.test(slug)
  const { rows: [project] } = valid
    ? await db.query<{ access: Access | null }>(
      `SELECT ${accessColumn} AS access FROM projects p WHERE p.slug = $3`, [user?.id, user?.role, slug],
    )
    : { rows: [] }
  if (!user && (!project?.access || needed === 'edit')) throw new HttpError(401, 'Inicia sesión para continuar.')
  if (!valid || !project?.access) throw new HttpError(404, 'Proyecto no encontrado.')
  if (needed === 'edit' && project.access !== 'edit') throw new HttpError(403, 'Solo puedes consultar este proyecto.')
  return slug
}
