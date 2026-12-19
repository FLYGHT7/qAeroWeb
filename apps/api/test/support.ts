import type { AddressInfo } from 'node:net'
import type pg from 'pg'
import type { Role } from '../../../shared/viewer.ts'
import { createApp } from '../src/app.ts'
import type { AppConfig } from '../src/auth.ts'
import { createPool } from '../src/db.ts'
import { migrate } from '../src/migrations.ts'
import { passwordHash } from '../src/password.ts'
import { codeAt, createVault, currentStep } from '../src/totp.ts'

const testDatabase = 'web_viewer_map_test'
export const origin = 'http://visor.test'
export const password = 'clave de prueba local'
export const secretKey = Buffer.alloc(32, 7)
const totpSecret = Buffer.from('12345678901234567890')

/** Deja la base de pruebas vacía y migrada. Nunca toca la base del visor. */
export async function freshDatabase(): Promise<pg.Pool> {
  const main = createPool()
  try {
    const { rowCount } = await main.query('SELECT 1 FROM pg_database WHERE datname = $1', [testDatabase])
    if (!rowCount) await main.query(`CREATE DATABASE ${testDatabase}`)
  } finally {
    await main.end()
  }
  const pool = createPool(testDatabase)
  const { rows: [current] } = await pool.query<{ name: string }>('SELECT current_database() AS name')
  if (current.name !== testDatabase) throw new Error('Las pruebas solo pueden usar su propia base.')
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
  await migrate(pool)
  return pool
}

export interface Reply { status: number; headers: Headers; body: any }
export type Client = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Reply>

export async function startApi(pool: pg.Pool, config: Partial<AppConfig> = {}) {
  const server = createApp(pool, { origins: [origin], secureCookies: false, behindProxy: false, secretKey, ...config }).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  /** Un cliente con su propia cookie, como un navegador. */
  function client(): Client {
    let cookie = ''
    return async (method, path, body, headers = {}) => {
      const res = await fetch(base + path, {
        method,
        headers: { origin, ...(body === undefined || body instanceof Uint8Array ? {} : { 'content-type': 'application/json' }), cookie, ...headers },
        body: body === undefined ? undefined : body instanceof Uint8Array ? Buffer.from(body) : JSON.stringify(body),
      })
      // Si llegan varias, queda la última, como en un navegador.
      const set = res.headers.getSetCookie().at(-1)
      if (set) cookie = set.split(';')[0]
      const text = await res.text()
      return { status: res.status, headers: res.headers, body: text && text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text }
    }
  }

  /** Entra con contraseña y código. Olvida el último código usado, para no esperar 30 segundos entre pruebas. */
  async function signIn(send: Client, email: string, pass = password) {
    const reply = await send('POST', '/api/auth/login', { email, password: pass })
    if (reply.body.user?.pending !== 'code') return reply
    await pool.query('UPDATE users SET totp_last_step = NULL WHERE email = $1', [email])
    return send('POST', '/api/auth/code', { code: codeAt(totpSecret, currentStep()) })
  }

  /** Cuenta lista para usar. Admin y WebEditor ya tienen la verificación en dos pasos. */
  async function account(role: Role, email: string) {
    const { rows: [user] } = await pool.query<{ id: string }>(
      'INSERT INTO users (email, name, password_hash, role) VALUES ($1, $1, $2, $3) RETURNING id',
      [email, await passwordHash(password), role],
    )
    if (role !== 'viewer') {
      await pool.query('UPDATE users SET totp_secret = $2 WHERE id = $1', [user.id, createVault(secretKey).seal(user.id, totpSecret)])
    }
    const send = client()
    const reply = await signIn(send, email)
    if (reply.status !== 200) throw new Error(`No se pudo iniciar sesión como ${email}.`)
    return { id: user.id, email, send }
  }

  return { client, account, signIn, close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }) }
}

export async function addProject(pool: pg.Pool, slug: string) {
  await pool.query('INSERT INTO projects (slug, name, bounds) VALUES ($1, $1, $2)', [slug, [-88, 15, -87, 16]])
  await pool.query(
    `INSERT INTO layers (project_slug, id, name, position, visible, style, geojson)
     VALUES ($1, 'area', 'Área', 0, true, '{"color":"#00a2ff","fillOpacity":0.2,"outline":"none"}', '{"type":"FeatureCollection","features":[]}')`,
    [slug],
  )
}

export async function grant(pool: pg.Pool, slug: string, userId: string, access: 'view' | 'edit') {
  await pool.query('INSERT INTO project_access VALUES ($1, $2, $3)', [slug, userId, access])
}
