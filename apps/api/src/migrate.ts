import { createPool } from './db.ts'
import { migrate } from './migrations.ts'

const pool = createPool()
try {
  await migrate(pool)
  console.log('Migraciones verificadas.')
} finally {
  await pool.end()
}
