import { readdir, readFile } from 'node:fs/promises'
import type pg from 'pg'
import { inTransaction } from './db.ts'

export async function migrate(pool: pg.Pool): Promise<void> {
  await inTransaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(7477, 1)')
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)')

    const directory = new URL('../migrations/', import.meta.url)
    const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()
    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations')
    const applied = new Set(rows.map(({ name }) => name))
    for (const file of files) {
      if (applied.has(file)) continue
      await client.query(await readFile(new URL(file, directory), 'utf8'))
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
    }
  })
}
