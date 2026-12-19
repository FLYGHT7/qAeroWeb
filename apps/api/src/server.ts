import { createApp } from './app.ts'
import { createPool } from './db.ts'

const db = createPool()
db.on('error', (error) => console.error('Se perdió una conexión de PostgreSQL.', error.message))

const port = Number(process.env.VIEWER_API_PORT || 3005)
const webPort = Number(process.env.VIEWER_WEB_PORT || 5175)
// En local se aceptan el servidor de Vite y la vista previa de la compilación.
const origins = process.env.VIEWER_ORIGIN
  ? [new URL(process.env.VIEWER_ORIGIN).origin]
  : [webPort, 4175].map((local) => `http://127.0.0.1:${local}`)
const server = createApp(db, { origins, secureCookies: origins.every((origin) => origin.startsWith('https:')) }).listen(port, '127.0.0.1', () => {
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
