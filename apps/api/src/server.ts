import { createApp } from './app.ts'
import { readConfig, refuseSuperuser } from './config.ts'
import { createPool } from './db.ts'

const config = readConfig(process.env)
const db = createPool()
db.on('error', (error) => console.error('Se perdió una conexión de PostgreSQL.', error.message))

const port = Number(process.env.VIEWER_API_PORT || 3005)
if (config.behindProxy) await refuseSuperuser(db)
const server = createApp(db, config).listen(port, '127.0.0.1', () => {
  console.log(`API del visor en http://127.0.0.1:${port}`)
})
server.on('error', async (error) => {
  console.error(error.message)
  await db.end()
  process.exitCode = 1
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => void db.end()))
}
