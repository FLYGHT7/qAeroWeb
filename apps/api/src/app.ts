import { readFileSync } from 'node:fs'
import express from 'express'
import type pg from 'pg'
import { createAuthentication, currentUser, optionalUser, protectWrites, requireRole } from './auth.ts'
import type { AppConfig } from './auth.ts'
import { createCommentsRouter } from './comments.ts'
import { HttpError, sendError } from './http.ts'
import { createIconsRouter } from './icons.ts'
import { createLayersRouter } from './layers.ts'
import { createProjectPasswords } from './project-password.ts'
import { createProjectsRouter } from './projects.ts'
import { createRecycleBinRouter } from './recycle-bin.ts'
import { createTwoFactorRouter } from './two-factor.ts'
import { createUsersRouter } from './users.ts'

const pendingMessages = {
  code: 'Enter your verification code to continue.',
  password: 'Change your temporary password to continue.',
  setup: 'Set up two-step verification to continue.',
} as const

/** The published commit. The release receiver writes it and checks it after the restart. */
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
  // Nginx runs on the same machine. Only Nginx is trusted to say who is calling.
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

  // Public maps use it too, so it needs no session.
  app.get('/api/config', (_req, res) => {
    res.json({ cesiumToken: config.cesiumToken })
  })

  const auth = createAuthentication(pool, config)
  app.use('/api', protectWrites(config.origins), express.json({ limit: '32kb' }), auth.loadSession)
  app.use('/api/auth', auth.router)
  app.use('/api/auth/two-factor', createTwoFactorRouter(pool, auth.vault))
  const passwords = createProjectPasswords(pool, config)
  app.use('/api/projects', passwords.router)
  // Signed-out people can only read projects. Each route also checks which ones.
  app.use('/api', (req, res, next) => {
    const reading = ['GET', 'HEAD'].includes(req.method) && /^\/projects(\/|$)/.test(req.path)
    const pending = (reading ? optionalUser(res) : currentUser(res))?.pending
    if (pending) throw new HttpError(403, pendingMessages[pending])
    next()
  })
  app.use('/api/projects', createProjectsRouter(pool, passwords.enteredBy), createLayersRouter(pool), createIconsRouter(pool, passwords.enteredBy), createCommentsRouter(pool))
  app.use('/api/users', requireRole('admin'), createUsersRouter(pool))
  app.use('/api/recycle-bin', requireRole('admin', 'web_editor'), createRecycleBinRouter(pool))
  app.use('/api', () => {
    throw new HttpError(404, 'Route not found.')
  })
  app.use(sendError)
  return app
}
