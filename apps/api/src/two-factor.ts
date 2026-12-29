import { Router } from 'express'
import type { Response } from 'express'
import type pg from 'pg'
import { isEditorRole } from '../../../shared/viewer.ts'
import type { TwoFactorSetup, TwoFactorStatus } from '../../../shared/viewer.ts'
import { currentUser } from './auth.ts'
import { inTransaction } from './db.ts'
import { asRecord, HttpError } from './http.ts'
import { hash, limitAttempts } from './limits.ts'
import { acceptablePassword, matchesPassword } from './password.ts'
import { base32, clearTwoFactor, matchingStep, newRecoveryCodes, newSecret, plainCode } from './totp.ts'
import type { Vault } from './totp.ts'

const issuer = 'FLYGHT7 Viewer'

/** Two-step verification settings for one's own account. */
export function createTwoFactorRouter(pool: pg.Pool, vault: Vault) {
  const router = Router()

  router.use((_req, res, next) => {
    const { pending } = currentUser(res)
    if (pending === 'code' || pending === 'password') throw new HttpError(403, 'Finish signing in to continue.')
    next()
  })

  async function confirmPassword(res: Response, password: unknown) {
    const { id } = currentUser(res)
    const key = hash(`password:${id}`)
    await limitAttempts(pool, res, [{ key, maximum: 8 }])
    const { rows: [account] } = await pool.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [id])
    if (!acceptablePassword(password) || !await matchesPassword(password, account?.password_hash)) {
      throw new HttpError(422, 'The password is incorrect.')
    }
    await pool.query('DELETE FROM login_limits WHERE rate_key = $1', [key])
  }

  router.get('/', async (_req, res) => {
    const { rows: [status] } = await pool.query<TwoFactorStatus>(
      `SELECT totp_secret IS NOT NULL AS enabled, (two_factor_required OR role IN ('admin', 'web_editor')) AS required,
         (SELECT count(*)::int FROM recovery_codes WHERE user_id = users.id) AS "recoveryCodes"
       FROM users WHERE id = $1`,
      [currentUser(res).id],
    )
    res.json(status)
  })

  router.post('/setup', async (req, res) => {
    const { id, pending } = currentUser(res)
    // Someone setting it up while signing in has just typed their password.
    if (pending !== 'setup') await confirmPassword(res, asRecord(req.body).password)
    const secret = newSecret()
    const { rows: [{ email }] } = await pool.query<{ email: string }>(
      'UPDATE users SET totp_pending = $2 WHERE id = $1 RETURNING email', [id, vault.seal(id, secret)],
    )
    const text = base32(secret)
    const query = `secret=${text}&issuer=${encodeURIComponent(issuer)}`
    const setup: TwoFactorSetup = {
      secret: text, uri: `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?${query}`,
    }
    res.json(setup)
  })

  router.post('/enable', async (req, res) => {
    const { id } = currentUser(res)
    const code = plainCode(asRecord(req.body).code)
    const codes = newRecoveryCodes()
    await inTransaction(pool, async (db) => {
      const { rows: [user] } = await db.query<{ totp_pending: string | null }>('SELECT totp_pending FROM users WHERE id = $1 FOR UPDATE', [id])
      if (!user?.totp_pending) throw new HttpError(409, 'Start the setup again.')
      const step = /^\d{6}$/.test(code) ? matchingStep(vault.open(id, user.totp_pending), code) : undefined
      if (step === undefined) throw new HttpError(422, 'The code is incorrect. Check that your phone sets its time automatically.')
      await db.query('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_step = $2 WHERE id = $1', [id, step])
      await db.query('DELETE FROM recovery_codes WHERE user_id = $1', [id])
      await db.query('INSERT INTO recovery_codes SELECT $1, unnest($2::text[])', [id, codes.map((entry) => vault.hashCode(id, plainCode(entry)))])
      await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [id, res.locals.session])
      await db.query('UPDATE sessions SET two_factor = true WHERE token_hash = $1', [res.locals.session])
    })
    res.json({ recoveryCodes: codes })
  })

  router.post('/disable', async (req, res) => {
    const { id, role } = currentUser(res)
    if (isEditorRole(role)) throw new HttpError(403, 'Your role requires two-step verification.')
    await confirmPassword(res, asRecord(req.body).password)
    await inTransaction(pool, async (db) => {
      const { rows: [account] } = await db.query<{ required: boolean }>(
        "SELECT (two_factor_required OR role IN ('admin', 'web_editor')) AS required FROM users WHERE id = $1 FOR UPDATE", [id],
      )
      if (!account) throw new HttpError(401, 'Sign in to continue.')
      if (account.required) throw new HttpError(403, 'Your account requires two-step verification.')
      await clearTwoFactor(db, id)
    })
    res.sendStatus(204)
  })

  return router
}
