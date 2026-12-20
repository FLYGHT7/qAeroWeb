import { Router } from 'express'
import type pg from 'pg'
import type { Account, Role } from '../../../shared/viewer.ts'
import { currentUser } from './auth.ts'
import { inTransaction } from './db.ts'
import { asName, asRecord, asUuid, HttpError, normalizeEmail } from './http.ts'
import { asNewPassword, passwordHash } from './password.ts'
import { clearTwoFactor } from './totp.ts'

const columns = 'id, name, email, role, active, requested, totp_secret IS NOT NULL AS "twoFactor"'

function asRole(value: unknown): Role {
  if (value === 'admin' || value === 'web_editor' || value === 'viewer') return value
  throw new HttpError(422, 'El rol no es válido.')
}

export function createUsersRouter(pool: pg.Pool) {
  const router = Router()

  router.get('/', async (_req, res) => {
    const { rows } = await pool.query<Account>(`SELECT ${columns} FROM users ORDER BY requested DESC, active DESC, name, email`)
    res.json(rows)
  })

  router.post('/', async (req, res) => {
    const body = asRecord(req.body)
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(422, 'Escribe un correo válido.')
    const name = asName(body.name)
    const role = asRole(body.role)
    const password = asNewPassword(body.password, { email, name })
    const { rows: [account] } = await pool.query<Account>(
      `INSERT INTO users (email, name, password_hash, role, must_change_password) VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (email) DO NOTHING RETURNING ${columns}`,
      [email, name, await passwordHash(password), role],
    )
    if (!account) throw new HttpError(409, 'Ya existe una cuenta con ese correo.')
    res.status(201).json(account)
  })

  router.patch('/:id', async (req, res) => {
    const id = asUuid(req.params.id)
    const body = asRecord(req.body)
    const role = body.role === undefined ? null : asRole(body.role)
    const active = body.active === undefined ? null : body.active
    if (active !== null && typeof active !== 'boolean') throw new HttpError(422, 'Indica si la cuenta está activa.')
    let password: string | null = null
    if (body.password !== undefined) {
      const { rows: [owner] } = await pool.query<{ email: string; name: string }>('SELECT email, name FROM users WHERE id = $1', [id])
      if (!owner) throw new HttpError(404, 'Cuenta no encontrada.')
      password = await passwordHash(asNewPassword(body.password, owner))
    }
    const resetTwoFactor = body.resetTwoFactor === true
    if (resetTwoFactor && id === currentUser(res).id) throw new HttpError(409, 'Cambia tu propia verificación desde Cuenta.')
    if (role === null && active === null && password === null && !resetTwoFactor) throw new HttpError(422, 'Indica qué quieres cambiar.')

    const account = await inTransaction(pool, async (db) => {
      // Pone en fila los cambios de rol y estado, para que dos Admin no se retiren a la vez.
      await db.query('SELECT pg_advisory_xact_lock(7477, 2)')
      const { rows: [current] } = await db.query<Account>(`SELECT ${columns} FROM users WHERE id = $1 FOR UPDATE`, [id])
      if (!current) throw new HttpError(404, 'Cuenta no encontrada.')
      const leavesAdmin = current.role === 'admin' && current.active &&
        (active === false || (role !== null && role !== 'admin'))
      if (leavesAdmin) {
        const { rowCount } = await db.query("SELECT 1 FROM users WHERE role = 'admin' AND active AND id <> $1 LIMIT 1", [id])
        if (!rowCount) throw new HttpError(409, 'Debe quedar al menos un Admin activo.')
      }
      if (resetTwoFactor) await clearTwoFactor(db, id)
      const { rows: [changed] } = await db.query<Account>(
        `UPDATE users SET role = COALESCE($2, role), active = COALESCE($3, active),
           requested = requested AND $3 IS NOT TRUE,
           password_hash = COALESCE($4, password_hash),
           must_change_password = CASE WHEN $4::text IS NULL THEN must_change_password ELSE $5 END
         WHERE id = $1 RETURNING ${columns}`,
        [id, role, active, password, id !== currentUser(res).id],
      )
      if (changed.role === 'viewer') {
        await db.query("UPDATE project_access SET access = 'view' WHERE user_id = $1", [id])
      }
      // Al subir de rol hay que entrar de nuevo: el rol exige más comprobaciones que el anterior.
      const promoted = current.role === 'viewer' && changed.role !== 'viewer'
      if (active === false || password || resetTwoFactor || promoted) await db.query('DELETE FROM sessions WHERE user_id = $1', [id])
      return changed
    })
    res.json(account)
  })

  // Solo se borran solicitudes. Una cuenta que ya se usó se desactiva.
  router.delete('/:id', async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1 AND requested', [asUuid(req.params.id)])
    if (!rowCount) throw new HttpError(404, 'Esa solicitud ya no está pendiente.')
    res.sendStatus(204)
  })

  return router
}
