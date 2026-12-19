import { createHash, randomBytes } from 'node:crypto'
import { isIPv6 } from 'node:net'
import { Router } from 'express'
import type { CookieOptions, Request, RequestHandler, Response } from 'express'
import type pg from 'pg'
import type { Role, SessionUser } from '../../../shared/viewer.ts'
import { inTransaction } from './db.ts'
import { asRecord, HttpError, normalizeEmail } from './http.ts'
import { acceptablePassword, asNewPassword, matchesPassword, passwordHash } from './password.ts'

export interface AppConfig {
  /** Orígenes desde los que se aceptan escrituras. */
  origins: readonly string[]
  secureCookies: boolean
  /** La API recibe las solicitudes a través de Nginx. */
  behindProxy: boolean
}

const sessionHours = 8
const badCredentials = 'El correo o la contraseña no son correctos.'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')

/** Con IPv6 una sola conexión dispone de toda una red /64, así que se cuenta la red. */
export function addressKey(address = ''): string {
  if (!isIPv6(address) || address.includes('.')) return address.replace(/^::ffff:/i, '')
  const [head, tail] = address.replace(/%.*/, '').split('::').map((part) => part.split(':').filter(Boolean))
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head
  return groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(':')
}

function readCookie(req: Request, name: string): string | undefined {
  const value = req.get('cookie')?.split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1)
  return value && /^[\w-]{43}$/.test(value) ? value : undefined
}

export function protectWrites(origins: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !origins.includes(req.get('origin') ?? '')) {
      throw new HttpError(403, 'Envía la solicitud desde el visor.')
    }
    next()
  }
}

export function currentUser(res: Response): SessionUser {
  const user: SessionUser | undefined = res.locals.user
  if (!user) throw new HttpError(401, 'Inicia sesión para continuar.')
  return user
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    if (!roles.includes(currentUser(res).role)) throw new HttpError(403, 'Tu cuenta no permite esta acción.')
    next()
  }
}

async function countAttempt(db: pg.PoolClient, key: string): Promise<number> {
  const { rows } = await db.query<{ attempts: number }>(
    `INSERT INTO login_limits (rate_key, attempts, expires_at)
     VALUES ($1, 1, now() + interval '10 minutes')
     ON CONFLICT (rate_key) DO UPDATE SET attempts = LEAST(login_limits.attempts + 1, 1000000)
     RETURNING attempts`,
    [key],
  )
  return rows[0].attempts
}

async function limitAttempts(pool: pg.Pool, res: Response, limits: [key: string, maximum: number][]) {
  const allowed = await inTransaction(pool, async (db) => {
    await db.query('DELETE FROM login_limits WHERE expires_at <= now()')
    for (const [key, maximum] of limits) {
      if (await countAttempt(db, key) > maximum) return false
    }
    return true
  })
  if (allowed) return
  res.set('Retry-After', '600')
  throw new HttpError(429, 'Demasiados intentos. Espera diez minutos y vuelve a probar.')
}

export function createAuthentication(pool: pg.Pool, config: AppConfig) {
  const router = Router()
  const cookieName = config.secureCookies ? '__Host-viewer_session' : 'viewer_session'
  const cookieOptions: CookieOptions = {
    path: '/', sameSite: 'lax', httpOnly: true, secure: config.secureCookies,
  }

  const loadSession: RequestHandler = async (req, res, next) => {
    const token = readCookie(req, cookieName)
    if (token) {
      const { rows: [user] } = await pool.query<SessionUser>(
        `SELECT u.id, u.name, u.role, u.must_change_password AS "mustChangePassword" FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
        [hash(token)],
      )
      if (user) res.locals.user = user
      else res.clearCookie(cookieName, cookieOptions)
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
    // El límite corto es por cuenta y dirección: fallar a propósito desde otro lugar no deja fuera a su dueño.
    await limitAttempts(pool, res, [[hash(`address:${address}`), 40], [ownKey, 8], [hash(`email:${email}`), 100]])

    const { rows: [account] } = await pool.query<{ id: string; password_hash: string }>(
      'SELECT id, password_hash FROM users WHERE email = $1 AND active', [email],
    )
    // Sin cuenta se calcula igualmente el hash, para no revelar por tiempo si existe.
    if (!await matchesPassword(body.password, account?.password_hash)) throw new HttpError(401, badCredentials)

    const token = randomBytes(32).toString('base64url')
    const previous = readCookie(req, cookieName)
    const user = await inTransaction(pool, async (db) => {
      const { rows: [active] } = await db.query<SessionUser>(
        'SELECT id, name, role, must_change_password AS "mustChangePassword" FROM users WHERE id = $1 AND active AND password_hash = $2 FOR UPDATE',
        [account.id, account.password_hash],
      )
      if (!active) throw new HttpError(401, badCredentials)
      await db.query('DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1', [previous ? hash(previous) : null])
      await db.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))',
        [hash(token), active.id, sessionHours],
      )
      await db.query('DELETE FROM login_limits WHERE rate_key = $1', [ownKey])
      return active
    })
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionHours * 60 * 60 * 1000 })
    res.json({ user })
  })

  router.post('/logout', async (req, res) => {
    const token = readCookie(req, cookieName)
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)])
    res.clearCookie(cookieName, cookieOptions)
    res.sendStatus(204)
  })

  router.post('/password', async (req, res) => {
    const user = currentUser(res)
    const body = asRecord(req.body)
    const { current } = body
    const key = hash(`password:${user.id}`)
    await limitAttempts(pool, res, [[key, 8]])
    const { rows: [account] } = await pool.query<{ password_hash: string; email: string; name: string }>(
      'SELECT password_hash, email, name FROM users WHERE id = $1', [user.id],
    )
    if (!acceptablePassword(current) || !await matchesPassword(current, account?.password_hash)) {
      throw new HttpError(422, 'La contraseña actual no es correcta.')
    }
    const password = asNewPassword(body.password, account)
    if (password === current) throw new HttpError(422, 'La contraseña nueva debe ser distinta de la actual.')
    const next = await passwordHash(password)
    await inTransaction(pool, async (db) => {
      const { rowCount } = await db.query(
        'UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1 AND password_hash = $3', [user.id, next, account.password_hash],
      )
      if (!rowCount) throw new HttpError(409, 'La contraseña cambió mientras tanto. Vuelve a iniciar sesión.')
      await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [user.id, hash(readCookie(req, cookieName)!)])
      await db.query('DELETE FROM login_limits WHERE rate_key = $1', [key])
    })
    res.sendStatus(204)
  })

  return { router, loadSession }
}
