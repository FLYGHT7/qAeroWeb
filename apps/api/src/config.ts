import type pg from 'pg'
import type { AppConfig } from './auth.ts'

const local = ['127.0.0.1', 'localhost', '[::1]']

function readKey(value = ''): Buffer {
  const key = Buffer.from(value, 'base64')
  if (key.length !== 32) {
    throw new Error('Indica en VIEWER_SECRET_KEY una clave de 32 bytes en base64. Crea una con: openssl rand -base64 32')
  }
  return key
}

/** Lee la configuración y se niega a publicar el visor sin HTTPS. */
export function readConfig(env: NodeJS.ProcessEnv): AppConfig {
  const secretKey = readKey(env.VIEWER_SECRET_KEY)
  if (!env.VIEWER_ORIGIN) {
    if (env.NODE_ENV === 'production') throw new Error('Indica en VIEWER_ORIGIN la dirección pública del visor.')
    // En local se aceptan el servidor de Vite y la vista previa de la compilación.
    const origins = [Number(env.VIEWER_WEB_PORT || 5175), 4175].map((port) => `http://127.0.0.1:${port}`)
    return { origins, secureCookies: false, behindProxy: false, secretKey }
  }
  const url = new URL(env.VIEWER_ORIGIN)
  const secure = url.protocol === 'https:'
  if (!secure && !(url.protocol === 'http:' && local.includes(url.hostname))) {
    throw new Error('VIEWER_ORIGIN debe empezar por https://. Sin HTTPS, la contraseña y la sesión viajarían sin cifrar.')
  }
  return { origins: [url.origin], secureCookies: secure, behindProxy: secure, secretKey }
}

/** Un superusuario de PostgreSQL puede ejecutar programas en el servidor. El visor publicado no debe serlo. */
export async function refuseSuperuser(pool: Pick<pg.Pool, 'query'>): Promise<void> {
  const { rows: [role] } = await pool.query<{ rolsuper: boolean }>('SELECT rolsuper FROM pg_roles WHERE rolname = current_user')
  if (role.rolsuper) throw new Error('La conexión usa un superusuario de PostgreSQL. Crea un rol propio para el visor.')
}
