import { createAdmin } from './admin.ts'
import { createPool } from './db.ts'

const pool = createPool()
try {
  const created = await createAdmin(pool, {
    email: process.env.VIEWER_ADMIN_EMAIL,
    password: process.env.VIEWER_ADMIN_PASSWORD,
    name: process.env.VIEWER_ADMIN_NAME,
  })
  console.log(created ? 'Admin account created.' : 'An Admin account already exists. Nothing was changed.')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await pool.end()
}
