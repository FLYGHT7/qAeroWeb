import { createPool, inTransaction } from './db.ts'
import { normalizeEmail } from './http.ts'
import { clearTwoFactor } from './totp.ts'

// For the only Admin, after losing the phone and the codes. Only someone with access to the server can use it.
const email = normalizeEmail(process.argv[2])
const pool = createPool()
try {
  if (!email) throw new Error('Give the email: npm run admin:reset-two-factor -- email@example.com')
  await inTransaction(pool, async (db) => {
    const { rows: [user] } = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1 FOR UPDATE', [email])
    if (!user) throw new Error('There is no account with that email.')
    await clearTwoFactor(db, user.id)
    await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id])
  })
  console.log('Two-step verification was reset. It will be set up again at the next sign-in.')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await pool.end()
}
