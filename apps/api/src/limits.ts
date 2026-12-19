import { createHash } from 'node:crypto'
import type { Response } from 'express'
import type pg from 'pg'
import { inTransaction } from './db.ts'
import { HttpError } from './http.ts'

export const hash = (value: string) => createHash('sha256').update(value).digest('hex')

interface Limit { key: string; maximum: number; minutes?: number }

async function countAttempt(db: pg.PoolClient, { key, minutes = 10 }: Limit): Promise<{ attempts: number; seconds: number }> {
  const { rows } = await db.query<{ attempts: number; seconds: number }>(
    `INSERT INTO login_limits (rate_key, attempts, expires_at)
     VALUES ($1, 1, now() + make_interval(mins => $2))
     ON CONFLICT (rate_key) DO UPDATE SET attempts = LEAST(login_limits.attempts + 1, 1000000)
     RETURNING attempts, ceil(extract(epoch FROM expires_at - now()))::int AS seconds`,
    [key, minutes],
  )
  return rows[0]
}

export async function limitAttempts(pool: pg.Pool, res: Response, limits: Limit[]) {
  const wait = await inTransaction(pool, async (db) => {
    await db.query('DELETE FROM login_limits WHERE expires_at <= now()')
    for (const limit of limits) {
      const { attempts, seconds } = await countAttempt(db, limit)
      if (attempts > limit.maximum) return seconds
    }
    return 0
  })
  if (!wait) return
  res.set('Retry-After', String(wait))
  throw new HttpError(429, wait > 600
    ? 'Demasiados intentos en un día. Espera unas horas o pide ayuda a un Admin.'
    : 'Demasiados intentos. Espera diez minutos y vuelve a probar.')
}
