import express from 'express'
import type pg from 'pg'
import { createAuthentication, currentUser, protectWrites, requireRole } from './auth.ts'
import type { AppConfig } from './auth.ts'
import { HttpError, sendError } from './http.ts'
import { createLayersRouter } from './layers.ts'
import { createProjectsRouter } from './projects.ts'
import { createUsersRouter } from './users.ts'

export function createApp(pool: pg.Pool, config: AppConfig) {
  const app = express()
  app.disable('x-powered-by')
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1')
      res.json({ status: 'ok', db: 'ok' })
    } catch {
      res.status(503).json({ status: 'unavailable', db: 'unavailable' })
    }
  })

  const auth = createAuthentication(pool, config)
  app.use('/api', protectWrites(config.origins), express.json({ limit: '32kb' }), auth.loadSession)
  app.use('/api/auth', auth.router)
  // Todo lo que sigue requiere una sesión.
  app.use('/api', (_req, res, next) => {
    currentUser(res)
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
