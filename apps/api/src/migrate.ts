import { createPool } from './db.ts'
import { migrate } from './migrations.ts'

const pool = createPool()
try {
  await migrate(pool)
  console.log('Migrations are up to date.')
} finally {
  await pool.end()
}
