import { createHmac, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import type { CookieOptions, Request } from 'express'
import type pg from 'pg'
import { minimumMapPassword } from '../../../shared/viewer.ts'
import { isSlug } from './access.ts'
import type { OpensWithPassword } from './access.ts'
import { addressKey, readCookie } from './auth.ts'
import type { AppConfig } from './auth.ts'
import { asRecord, HttpError } from './http.ts'
import { hash, limitAttempts } from './limits.ts'
import { matchesPassword } from './password.ts'

const rememberDays = 30

const clean = (value: unknown) => typeof value === 'string' && value.length <= 128 ? value.trim() : ''

/** Checks a new password for a project. It is easier than the one of an account: people send it to each other. */
export function asMapPassword(value: unknown): string {
  const password = clean(value)
  if (password.length < minimumMapPassword || !password.isWellFormed()) {
    throw new HttpError(422, { key: 'Use a project password of {minimum} to 128 characters.', params: { minimum: minimumMapPassword } })
  }
  return password
}

/** Lets people without access view a project with its password. The browser keeps a cookie that proves it was entered. */
export function createProjectPasswords(pool: pg.Pool, config: AppConfig) {
  const router = Router()
  const nameOf = (slug: string) => `${config.secureCookies ? '__Host-' : ''}viewer_map_${slug}`
  const cookieOptions: CookieOptions = {
    path: '/', sameSite: 'lax', httpOnly: true, secure: config.secureCookies, maxAge: rememberDays * 24 * 3600_000,
  }
  /** It depends on the saved password: changing or removing it leaves every browser out. */
  const proof = (slug: string, saved: string) => createHmac('sha256', config.secretKey).update(`map:${slug}:${saved}`).digest('base64url')

  /** Whether the browser of the request already entered the password of a project. */
  const enteredBy = (req: Request): OpensWithPassword => (slug, saved) => {
    const cookie = readCookie(req, nameOf(slug))
    return cookie !== undefined && timingSafeEqual(Buffer.from(cookie), Buffer.from(proof(slug, saved)))
  }

  router.post('/:slug/unlock', async (req, res) => {
    const { slug } = req.params
    const password = clean(asRecord(req.body).password)
    if (!isSlug(slug)) throw new HttpError(404, 'Project not found.')
    const address = addressKey(req.ip)
    const ownKey = hash(`map:${slug} address:${address}`)
    await limitAttempts(pool, res, [
      { key: hash(`map-address:${address}`), maximum: 40 }, { key: ownKey, maximum: 8 }, { key: hash(`map:${slug}`), maximum: 100 },
    ])
    const { rows: [project] } = await pool.query<{ saved: string }>(
      'SELECT view_password AS saved FROM projects WHERE slug = $1 AND view_password IS NOT NULL AND deleted_at IS NULL', [slug],
    )
    // The same answer, and in the same time, if there is no such project.
    if (!await matchesPassword(password, project?.saved)) throw new HttpError(422, 'The password is incorrect.')
    await pool.query('DELETE FROM login_limits WHERE rate_key = $1', [ownKey])
    res.cookie(nameOf(slug), proof(slug, project.saved), cookieOptions)
    res.sendStatus(204)
  })

  return { router, enteredBy }
}
