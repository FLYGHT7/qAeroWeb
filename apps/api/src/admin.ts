import type pg from 'pg'
import { inTransaction } from './db.ts'
import { asName, normalizeEmail } from './http.ts'
import { acceptablePassword, passwordHash } from './password.ts'

/** Crea el primer Admin. Devuelve false si ya hay uno. */
export async function createAdmin(
  pool: pg.Pool, input: { email?: string; password?: string; name?: string },
): Promise<boolean> {
  return inTransaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(7477, 2)')
    if ((await db.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1")).rowCount) return false
    const email = normalizeEmail(input.email)
    if (!email) throw new Error('Indica un correo válido en VIEWER_ADMIN_EMAIL.')
    if (!acceptablePassword(input.password)) {
      throw new Error('Indica en VIEWER_ADMIN_PASSWORD una contraseña de al menos 12 caracteres.')
    }
    await db.query(
      "INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')",
      [email, asName(input.name || 'Administración'), await passwordHash(input.password)],
    )
    return true
  })
}
