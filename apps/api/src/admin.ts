import type pg from 'pg'
import { inTransaction } from './db.ts'
import { asName, normalizeEmail } from './http.ts'
import { asNewPassword, passwordHash } from './password.ts'

/** Creates the first Admin. Returns false if there is one already. */
export async function createAdmin(
  pool: pg.Pool, input: { email?: string; password?: string; name?: string },
): Promise<boolean> {
  return inTransaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(7477, 2)')
    if ((await db.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1")).rowCount) return false
    const email = normalizeEmail(input.email)
    if (!email) throw new Error('Set a valid email in VIEWER_ADMIN_EMAIL.')
    const name = asName(input.name || 'Administrator')
    const password = asNewPassword(input.password, { email, name })
    await db.query(
      "INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')",
      [email, name, await passwordHash(password)],
    )
    return true
  })
}
