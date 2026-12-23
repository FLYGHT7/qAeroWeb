import type pg from 'pg'
import type { AppConfig } from './auth.ts'

const local = ['127.0.0.1', 'localhost', '[::1]']

function readKey(value = ''): Buffer {
  const key = Buffer.from(value, 'base64')
  if (key.length !== 32) {
    throw new Error('Set VIEWER_SECRET_KEY to a 32-byte key in base64. Create one with: openssl rand -base64 32')
  }
  return key
}

/** Reads the configuration and refuses to publish the viewer without HTTPS. */
export function readConfig(env: NodeJS.ProcessEnv): AppConfig {
  const secretKey = readKey(env.VIEWER_SECRET_KEY)
  const cesiumToken = env.VIEWER_CESIUM_TOKEN?.trim() ?? ''
  if (!env.VIEWER_ORIGIN) {
    if (env.NODE_ENV === 'production') throw new Error('Set VIEWER_ORIGIN to the public address of the viewer.')
    // Locally, the Vite server and the build preview are accepted.
    const origins = [Number(env.VIEWER_WEB_PORT || 5175), 4175].map((port) => `http://127.0.0.1:${port}`)
    return { origins, secureCookies: false, behindProxy: false, secretKey, cesiumToken }
  }
  const url = new URL(env.VIEWER_ORIGIN)
  const secure = url.protocol === 'https:'
  if (!secure && !(url.protocol === 'http:' && local.includes(url.hostname))) {
    throw new Error('VIEWER_ORIGIN must start with https://. Without HTTPS, the password and the session would travel unencrypted.')
  }
  return { origins: [url.origin], secureCookies: secure, behindProxy: secure, secretKey, cesiumToken }
}

/** A PostgreSQL superuser can run programs on the server. The published viewer must not be one. */
export async function refuseSuperuser(pool: Pick<pg.Pool, 'query'>): Promise<void> {
  const { rows: [role] } = await pool.query<{ rolsuper: boolean }>('SELECT rolsuper FROM pg_roles WHERE rolname = current_user')
  if (role.rolsuper) throw new Error('The connection uses a PostgreSQL superuser. Create a role for the viewer.')
}
