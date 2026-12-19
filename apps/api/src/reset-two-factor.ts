import { createPool, inTransaction } from './db.ts'
import { normalizeEmail } from './http.ts'
import { clearTwoFactor } from './totp.ts'

// Para el único Admin que perdió el teléfono y los códigos. Solo puede usarlo quien ya tiene acceso al servidor.
const email = normalizeEmail(process.argv[2])
const pool = createPool()
try {
  if (!email) throw new Error('Indica el correo: npm run admin:reset-two-factor -- correo@ejemplo.com')
  await inTransaction(pool, async (db) => {
    const { rows: [user] } = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1 FOR UPDATE', [email])
    if (!user) throw new Error('No hay una cuenta con ese correo.')
    await clearTwoFactor(db, user.id)
    await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id])
  })
  console.log('Verificación en dos pasos restablecida. Al entrar se configurará de nuevo.')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await pool.end()
}
