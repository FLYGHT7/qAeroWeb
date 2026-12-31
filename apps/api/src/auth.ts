import { randomBytes } from 'node:crypto'
import { isIPv6 } from 'node:net'
import { Router } from 'express'
import type { CookieOptions, Request, RequestHandler, Response } from 'express'
import type pg from 'pg'
import type { Role, SessionUser } from '../../../shared/viewer.ts'
import { inTransaction } from './db.ts'
import { asName, asRecord, HttpError, normalizeEmail } from './http.ts'
import { hash, limitAttempts } from './limits.ts'
import { acceptablePassword, asNewPassword, matchesPassword, passwordHash } from './password.ts'
import { createVault, spendCode } from './totp.ts'

export interface AppConfig {
  /** Origins that are allowed to write. */
  origins: readonly string[]
  secureCookies: boolean
  /** The API receives its requests through Nginx. */
  behindProxy: boolean
  /** Encrypts the two-step verification secrets. 32 bytes. */
  secretKey: Buffer
  /** For terrain and 3D buildings. Every browser gets it. Empty if there is none. */
  cesiumToken: string
}

const sessionHours = 8
/** How long a sign-in with the right password waits for its code. */
const codeMinutes = 10
const badCredentials = 'The email or password is incorrect.'

/** A single IPv6 connection has a whole /64 network, so the network is what counts. */
export function addressKey(address = ''): string {
  if (!isIPv6(address) || address.includes('.')) return address.replace(/^::ffff:/i, '')
  const [head, tail] = address.replace(/%.*/, '').split('::').map((part) => part.split(':').filter(Boolean))
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head
  return groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(':')
}

export function readCookie(req: Request, name: string): string | undefined {
  const value = req.get('cookie')?.split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1)
  return value && /^[\w-]{43}$/.test(value) ? value : undefined
}

export function protectWrites(origins: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !origins.includes(req.get('origin') ?? '')) {
      throw new HttpError(403, 'Send the request from the viewer.')
    }
    next()
  }
}

/** The account, or null for someone viewing while signed out. */
export function optionalUser(res: Response): SessionUser | null {
  return res.locals.user ?? null
}

export function currentUser(res: Response): SessionUser {
  const user = optionalUser(res)
  if (!user) throw new HttpError(401, 'Sign in to continue.')
  return user
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    if (!roles.includes(currentUser(res).role)) throw new HttpError(403, 'Your account does not allow this action.')
    next()
  }
}

interface AccountState extends Pick<SessionUser, 'id' | 'name' | 'role'> {
  mustChangePassword: boolean
  enrolled: boolean
  requiresTwoFactor: boolean
}
const stateColumns = `u.id, u.name, u.role, u.must_change_password AS "mustChangePassword", u.totp_secret IS NOT NULL AS enrolled,
  (u.two_factor_required OR u.role IN ('admin', 'web_editor')) AS "requiresTwoFactor"`

/** What is left before using the viewer. The code goes first: without it, the password alone cannot change anything. */
function toSessionUser({ id, name, role, mustChangePassword, enrolled, requiresTwoFactor }: AccountState, verified: boolean): SessionUser {
  const pending = enrolled && !verified ? 'code' : mustChangePassword ? 'password' : !enrolled && requiresTwoFactor ? 'setup' : null
  return { id, name, role, pending }
}

export function createAuthentication(pool: pg.Pool, config: AppConfig) {
  const router = Router()
  const vault = createVault(config.secretKey)
  const cookieName = config.secureCookies ? '__Host-viewer_session' : 'viewer_session'
  const cookieOptions: CookieOptions = {
    path: '/', sameSite: 'lax', httpOnly: true, secure: config.secureCookies,
  }

  async function openSession(db: pg.PoolClient, req: Request, account: AccountState, verified: boolean) {
    const user = toSessionUser(account, verified)
    const token = randomBytes(32).toString('base64url')
    const previous = readCookie(req, cookieName)
    const minutes = user.pending === 'code' ? codeMinutes : sessionHours * 60
    await db.query('DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1', [previous ? hash(previous) : null])
    await db.query(
      'INSERT INTO sessions (token_hash, user_id, two_factor, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))',
      [hash(token), user.id, verified, minutes],
    )
    return { user, token, maxAge: minutes * 60_000 }
  }

  const loadSession: RequestHandler = async (req, res, next) => {
    const token = readCookie(req, cookieName)
    if (token) {
      const { rows: [account] } = await pool.query<AccountState & { verified: boolean }>(
        `SELECT ${stateColumns}, s.two_factor AS verified FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
        [hash(token)],
      )
      if (account) {
        res.locals.user = toSessionUser(account, account.verified)
        res.locals.session = hash(token)
      } else res.clearCookie(cookieName, cookieOptions)
    }
    next()
  }

  router.get('/session', (_req, res) => {
    res.json({ user: res.locals.user ?? null })
  })

  router.post('/login', async (req, res) => {
    const body = asRecord(req.body)
    const email = normalizeEmail(body.email)
    if (!email || !acceptablePassword(body.password)) throw new HttpError(401, badCredentials)
    const address = addressKey(req.ip)
    const ownKey = hash(`email:${email} address:${address}`)
    // The short limit is per account and address: failing on purpose from elsewhere does not lock the owner out.
    await limitAttempts(pool, res, [
      { key: hash(`address:${address}`), maximum: 40 }, { key: ownKey, maximum: 8 }, { key: hash(`email:${email}`), maximum: 100 },
    ])

    const { rows: [account] } = await pool.query<{ id: string; password_hash: string; requested: boolean }>(
      'SELECT id, password_hash, requested FROM users WHERE email = $1 AND (active OR requested)', [email],
    )
    // The hash is computed even without an account, so that timing does not reveal whether it exists.
    if (!await matchesPassword(body.password, account?.password_hash)) throw new HttpError(401, badCredentials)
    const { user, token, maxAge } = await inTransaction(pool, async (db) => {
      // A request from the previous release may have finished after the signup migration.
      if (account.requested) {
        await db.query(
          `UPDATE users SET role = 'web_editor', active = true, requested = false
           WHERE id = $1 AND password_hash = $2 AND requested`,
          [account.id, account.password_hash],
        )
      }
      const { rows: [active] } = await db.query<AccountState & { temporary_password_state: 'unused' | 'used' | null }>(
        `SELECT ${stateColumns}, u.temporary_password_state FROM users u
         WHERE u.id = $1 AND u.active AND u.password_hash = $2 FOR UPDATE`,
        [account.id, account.password_hash],
      )
      if (!active || active.temporary_password_state === 'used') throw new HttpError(401, badCredentials)
      if (active.temporary_password_state === 'unused') {
        await db.query("UPDATE users SET temporary_password_state = 'used' WHERE id = $1", [active.id])
      }
      await db.query('DELETE FROM login_limits WHERE rate_key = $1', [ownKey])
      return openSession(db, req, active, false)
    })
    res.cookie(cookieName, token, { ...cookieOptions, maxAge })
    res.json({ user })
  })

  router.post('/register', async (req, res) => {
    const body = asRecord(req.body)
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(422, 'Enter a valid email.')
    const name = asName(body.name)
    const password = asNewPassword(body.password, { email, name })
    await limitAttempts(pool, res, [{ key: hash(`register:${addressKey(req.ip)}`), maximum: 5, minutes: 60 }])
    await pool.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'web_editor')
       ON CONFLICT (email) DO NOTHING`,
      [email, name, await passwordHash(password)],
    )
    // The answer is the same if the email already had an account, so as not to reveal who uses the viewer.
    res.sendStatus(202)
  })

  router.post('/code', async (req, res) => {
    const { id, pending } = currentUser(res)
    if (pending !== 'code') throw new HttpError(409, 'This session is already verified.')
    const { code } = asRecord(req.body)
    // Whoever gets here knows the password. The daily limit stops them from patiently trying codes.
    const limits = [{ key: hash(`code:${id}`), maximum: 8 }, { key: hash(`code-day:${id}`), maximum: 50, minutes: 24 * 60 }]
    await limitAttempts(pool, res, limits)
    const { user, token, maxAge } = await inTransaction(pool, async (db) => {
      const { rows: [account] } = await db.query<AccountState>(
        `SELECT ${stateColumns} FROM users u JOIN sessions s ON s.user_id = u.id
         WHERE s.token_hash = $1 AND u.active FOR UPDATE`,
        [res.locals.session],
      )
      if (!account) throw new HttpError(401, 'Sign in to continue.')
      if (!await spendCode(db, vault, id, code)) throw new HttpError(422, 'The code is incorrect or was already used.')
      await db.query('DELETE FROM login_limits WHERE rate_key = ANY($1)', [limits.map(({ key }) => key)])
      return openSession(db, req, account, true)
    })
    res.cookie(cookieName, token, { ...cookieOptions, maxAge })
    res.json({ user })
  })

  router.post('/logout', async (req, res) => {
    const token = readCookie(req, cookieName)
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)])
    res.clearCookie(cookieName, cookieOptions)
    res.sendStatus(204)
  })

  router.post('/name', async (req, res) => {
    const user = currentUser(res)
    if (user.pending) throw new HttpError(403, 'Finish signing in to continue.')
    await pool.query('UPDATE users SET name = $2 WHERE id = $1', [user.id, asName(asRecord(req.body).name)])
    res.sendStatus(204)
  })

  router.post('/password', async (req, res) => {
    const user = currentUser(res)
    const body = asRecord(req.body)
    if (user.pending === 'code') throw new HttpError(403, 'Enter your verification code to continue.')
    const { current } = body
    const key = hash(`password:${user.id}`)
    await limitAttempts(pool, res, [{ key, maximum: 8 }])
    const { rows: [account] } = await pool.query<{ password_hash: string; email: string; name: string }>(
      'SELECT password_hash, email, name FROM users WHERE id = $1', [user.id],
    )
    if (!acceptablePassword(current) || !await matchesPassword(current, account?.password_hash)) {
      throw new HttpError(422, 'The current password is incorrect.')
    }
    const password = asNewPassword(body.password, account)
    if (password === current) throw new HttpError(422, 'The new password must be different from the current one.')
    const next = await passwordHash(password)
    await inTransaction(pool, async (db) => {
      const { rowCount } = await db.query(
        `UPDATE users SET password_hash = $2, must_change_password = false, temporary_password_state = NULL
         WHERE id = $1 AND password_hash = $3`, [user.id, next, account.password_hash],
      )
      if (!rowCount) throw new HttpError(409, 'The password changed in the meantime. Sign in again.')
      await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [user.id, res.locals.session])
      await db.query('DELETE FROM login_limits WHERE rate_key = $1', [key])
    })
    res.sendStatus(204)
  })

  return { router, loadSession, vault }
}
