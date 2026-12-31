import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import type pg from 'pg'
import { isEditorRole } from '../../../shared/viewer.ts'
import type { Account, AdminOverview, Role } from '../../../shared/viewer.ts'
import { currentUser } from './auth.ts'
import { inTransaction } from './db.ts'
import { asName, asRecord, asUuid, HttpError, normalizeEmail } from './http.ts'
import { asNewPassword, passwordHash } from './password.ts'
import { clearTwoFactor } from './totp.ts'

const columns = `id, name, email, role, active, requested,
  totp_secret IS NOT NULL AS "twoFactor", two_factor_required AS "requireTwoFactor"`

function asRole(value: unknown): Role {
  if (value === 'admin' || value === 'web_editor' || value === 'commentator' || value === 'viewer') return value
  throw new HttpError(422, 'The role is not valid.')
}

function twoFactorRequirement(value: unknown): boolean | null {
  if (value === undefined) return null
  if (typeof value !== 'boolean') throw new HttpError(422, 'The request is not valid.')
  return value
}

export function createUsersRouter(pool: pg.Pool) {
  const router = Router()

  async function accounts() {
    const { rows } = await pool.query<Account>(`SELECT ${columns} FROM users ORDER BY requested DESC, active DESC, name, email`)
    return rows
  }

  router.get('/', async (_req, res) => res.json(await accounts()))

  router.get('/overview', async (_req, res) => {
    const [users, { rows: [maps] }] = await Promise.all([
      accounts(),
      pool.query<Omit<AdminOverview, 'accounts'>>(
        `SELECT count(*)::int AS projects, (count(*) FILTER (WHERE public))::int AS "publicProjects",
           (SELECT count(*)::int FROM layers l JOIN projects p ON p.slug = l.project_slug WHERE p.deleted_at IS NULL) AS layers
         FROM projects WHERE deleted_at IS NULL`,
      ),
    ])
    res.json({ accounts: users, ...maps } satisfies AdminOverview)
  })

  router.post('/', async (req, res) => {
    const body = asRecord(req.body)
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(422, 'Enter a valid email.')
    const name = asName(body.name === undefined ? email.split('@')[0].slice(0, 120) : body.name)
    const role = asRole(body.role)
    const requireTwoFactor = twoFactorRequirement(body.requireTwoFactor) ?? false
    const temporaryPassword = body.password === undefined ? randomBytes(24).toString('base64url') : undefined
    const password = temporaryPassword ?? asNewPassword(body.password, { email, name })
    const { rows: [account] } = await pool.query<Account>(
      `INSERT INTO users (email, name, password_hash, role, must_change_password, temporary_password_state, two_factor_required)
       VALUES ($1, $2, $3, $4, true, $5, $6)
       ON CONFLICT (email) DO NOTHING RETURNING ${columns}`,
      [email, name, await passwordHash(password), role, temporaryPassword ? 'unused' : null, requireTwoFactor],
    )
    if (!account) throw new HttpError(409, 'An account with that email already exists.')
    res.status(201).json(temporaryPassword ? { ...account, temporaryPassword } : account)
  })

  router.patch('/:id', async (req, res) => {
    const id = asUuid(req.params.id)
    const body = asRecord(req.body)
    const role = body.role === undefined ? null : asRole(body.role)
    const active = body.active === undefined ? null : body.active
    const requireTwoFactor = twoFactorRequirement(body.requireTwoFactor)
    const ownAccount = id === currentUser(res).id
    if (active !== null && typeof active !== 'boolean') throw new HttpError(422, 'Say whether the account is active.')
    if (body.generatePassword !== undefined && body.generatePassword !== true) throw new HttpError(422, 'The request is not valid.')
    if (body.generatePassword && (ownAccount || body.password !== undefined)) throw new HttpError(422, 'The request is not valid.')
    const temporaryPassword = body.generatePassword ? randomBytes(24).toString('base64url') : undefined
    let password: string | null = null
    if (temporaryPassword) {
      password = await passwordHash(temporaryPassword)
    } else if (body.password !== undefined) {
      const { rows: [owner] } = await pool.query<{ email: string; name: string }>('SELECT email, name FROM users WHERE id = $1', [id])
      if (!owner) throw new HttpError(404, 'Account not found.')
      password = await passwordHash(asNewPassword(body.password, owner))
    }
    const resetTwoFactor = body.resetTwoFactor === true
    if (resetTwoFactor && ownAccount) throw new HttpError(409, 'Change your own verification from Account.')
    if (role === null && active === null && requireTwoFactor === null && password === null && !resetTwoFactor) {
      throw new HttpError(422, 'Say what you want to change.')
    }

    const account = await inTransaction(pool, async (db) => {
      // Queues role and status changes, so that two Admins cannot step down at the same time.
      await db.query('SELECT pg_advisory_xact_lock(7477, 2)')
      const { rows: [current] } = await db.query<Account>(`SELECT ${columns} FROM users WHERE id = $1 FOR UPDATE`, [id])
      if (!current) throw new HttpError(404, 'Account not found.')
      const leavesAdmin = current.role === 'admin' && current.active &&
        (active === false || (role !== null && role !== 'admin'))
      if (leavesAdmin) {
        const { rowCount } = await db.query("SELECT 1 FROM users WHERE role = 'admin' AND active AND id <> $1 LIMIT 1", [id])
        if (!rowCount) throw new HttpError(409, 'At least one Admin must stay active.')
      }
      if (resetTwoFactor) await clearTwoFactor(db, id)
      const { rows: [changed] } = await db.query<Account>(
        `UPDATE users SET role = COALESCE($2, role), active = COALESCE($3, active),
           requested = requested AND $3 IS NOT TRUE,
           password_hash = COALESCE($4, password_hash),
           must_change_password = CASE WHEN $4::text IS NULL THEN must_change_password ELSE $5 END,
           temporary_password_state = CASE WHEN $4::text IS NULL THEN temporary_password_state ELSE $6 END,
           two_factor_required = COALESCE($7, two_factor_required)
         WHERE id = $1 RETURNING ${columns}`,
        [id, role, active, password, !ownAccount, temporaryPassword ? 'unused' : null, requireTwoFactor],
      )
      if (!isEditorRole(changed.role)) {
        await db.query("UPDATE project_access SET access = 'view' WHERE user_id = $1", [id])
      }
      // A promotion requires signing in again: the new role needs more checks than the old one.
      const promoted = changed.role !== current.role && isEditorRole(changed.role) && (changed.role === 'admin' || !isEditorRole(current.role))
      const needsEnrollment = !current.requireTwoFactor && changed.requireTwoFactor && !changed.twoFactor
      if (active === false || password || resetTwoFactor || promoted || needsEnrollment) {
        await db.query('DELETE FROM sessions WHERE user_id = $1', [id])
      }
      return changed
    })
    res.json(temporaryPassword ? { ...account, temporaryPassword } : account)
  })

  // Only requests are deleted. An account that has been used is deactivated instead.
  router.delete('/:id', async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1 AND requested', [asUuid(req.params.id)])
    if (!rowCount) throw new HttpError(404, 'That request is no longer pending.')
    res.sendStatus(204)
  })

  return router
}
