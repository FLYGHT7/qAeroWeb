import pg from 'pg'

/** Con `database` se abre otra base del mismo servidor. Lo usan las pruebas. */
export function createPool(database?: string): pg.Pool {
  const options = { connectionTimeoutMillis: 3000, max: 5 }
  if (process.env.DATABASE_URL) {
    const url = new URL(process.env.DATABASE_URL)
    if (database) url.pathname = `/${database}`
    return new pg.Pool({ ...options, connectionString: url.href })
  }
  if (!process.env.VIEWER_DB_PASSWORD) {
    throw new Error('Configura VIEWER_DB_PASSWORD en .env o indica una DATABASE_URL.')
  }
  return new pg.Pool({
    ...options,
    host: '127.0.0.1',
    port: Number(process.env.VIEWER_DB_PORT || 55434),
    database: database ?? 'web_viewer_map',
    user: 'web_viewer_map',
    password: process.env.VIEWER_DB_PASSWORD,
  })
}

export async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let releaseError: Error | undefined
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      releaseError = rollbackError instanceof Error ? rollbackError : new Error('ROLLBACK failed')
    }
    throw error
  } finally {
    client.release(releaseError)
  }
}
