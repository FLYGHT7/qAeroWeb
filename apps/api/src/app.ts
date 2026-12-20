import { readFileSync } from 'node:fs'
import express from 'express'
import type pg from 'pg'
import { createAuthentication, currentUser, optionalUser, protectWrites, requireRole } from './auth.ts'
import type { AppConfig } from './auth.ts'
import { HttpError, sendError } from './http.ts'
import { createLayersRouter } from './layers.ts'
import { createProjectsRouter } from './projects.ts'
import { createTwoFactorRouter } from './two-factor.ts'
import { createUsersRouter } from './users.ts'

const pendingMessages = {
  code: 'Escribe el código de verificación para continuar.',
  password: 'Cambia tu contraseña temporal para continuar.',
  setup: 'Configura la verificación en dos pasos para continuar.',
}

/** El commit publicado. El instalador lo escribe y lo comprueba después de arrancar. */
function readRevision(): string | undefined {
  try {
    return readFileSync(new URL('../../../REVISION', import.meta.url), 'utf8').trim()
  } catch {
    return undefined
  }
}

export function createApp(pool: pg.Pool, config: AppConfig) {
  const app = express()
  const revision = readRevision()
  app.disable('x-powered-by')
  // Nginx corre en la misma máquina. Solo a él se le cree la dirección de quien llama.
  app.set('trust proxy', config.behindProxy ? 'loopback' : false)
  app.use('/api', (_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      ...(config.secureCookies && { 'Strict-Transport-Security': 'max-age=31536000' }),
    })
    next()
  })

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1')
      res.json({ status: 'ok', db: 'ok', revision })
    } catch {
      res.status(503).json({ status: 'unavailable', db: 'unavailable' })
    }
  })

  const auth = createAuthentication(pool, config)
  app.use('/api', protectWrites(config.origins), express.json({ limit: '32kb' }), auth.loadSession)
  app.use('/api/auth', auth.router)
  app.use('/api/auth/two-factor', createTwoFactorRouter(pool, auth.vault))
  // Sin sesión solo se pueden leer proyectos. Cada ruta comprueba además cuáles.
  app.use('/api', (req, res, next) => {
    const reading = ['GET', 'HEAD'].includes(req.method) && /^\/projects(\/|$)/.test(req.path)
    const pending = (reading ? optionalUser(res) : currentUser(res))?.pending
    if (pending) throw new HttpError(403, pendingMessages[pending])
    next()
  })
  app.use('/api/projects', createProjectsRouter(pool), createLayersRouter(pool))
  app.use('/api/users', requireRole('admin'), createUsersRouter(pool))
  app.use('/api', () => {
    throw new HttpError(404, 'Ruta no encontrada.')
  })
  app.use(sendError)
  return app
}
