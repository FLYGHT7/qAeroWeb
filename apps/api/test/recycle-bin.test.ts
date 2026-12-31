import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { emptyRecycleBin } from '../src/recycle-bin.ts'
import { addProject, freshDatabase, grant, startApi } from './support.ts'

let pool: pg.Pool
let api: Awaited<ReturnType<typeof startApi>>
before(async () => {
  pool = await freshDatabase()
  api = await startApi(pool)
})
beforeEach(() => pool.query('TRUNCATE users, projects, login_limits CASCADE'))
after(async () => {
  await api?.close()
  await pool?.end()
})

const path = '/api/projects/shared'
const bin = '/api/recycle-bin'
const deletedAgo = (days: number) => pool.query("UPDATE projects SET deleted_at = now() - make_interval(days => $1) WHERE slug = 'shared'", [days])

/** Ana created the project, Beto also edits it and Carla only views it. */
async function cast() {
  await addProject(pool, 'shared')
  const admin = await api.account('admin', 'admin@visor.test')
  const ana = await api.account('web_editor', 'ana@visor.test')
  const beto = await api.account('web_editor', 'beto@visor.test')
  const carla = await api.account('viewer', 'carla@visor.test')
  await pool.query("UPDATE projects SET created_by = $1 WHERE slug = 'shared'", [ana.id])
  await grant(pool, 'shared', ana.id, 'edit')
  await grant(pool, 'shared', beto.id, 'edit')
  await grant(pool, 'shared', carla.id, 'view')
  return { admin, ana, beto, carla, anonymous: { send: api.client() } }
}

test('a deleted project is closed to everyone, and comes back as it was', async () => {
  const people = await cast()
  const { admin, ana, beto, carla, anonymous } = people
  await admin.send('PATCH', path, { public: true })
  const before = (await ana.send('GET', path)).body
  assert.equal((await ana.send('DELETE', path)).status, 204)
  for (const [name, { send }] of Object.entries(people)) {
    const status = name === 'anonymous' ? 401 : 404
    assert.deepEqual([(await send('GET', path)).status, (await send('GET', `${path}/layers/area/geojson`)).status], [status, status], name)
    assert.deepEqual((await send('GET', '/api/projects')).body, [], name)
  }
  assert.deepEqual([(await admin.send('PATCH', path, { name: 'No' })).status, (await ana.send('DELETE', path)).status], [404, 404])
  const { body: { projects, publicProjects, layers } } = await admin.send('GET', '/api/users/overview')
  assert.deepEqual([projects, publicProjects, layers], [0, 0, 0])

  const listed = [{ slug: 'shared', name: 'shared', daysLeft: 30 }]
  assert.deepEqual([(await ana.send('GET', bin)).body, (await admin.send('GET', bin)).body, (await beto.send('GET', bin)).body], [listed, listed, []])
  assert.deepEqual([(await carla.send('GET', bin)).status, (await anonymous.send('GET', bin)).status], [403, 401])
  assert.deepEqual([(await carla.send('POST', `${bin}/shared/restore`)).status, (await anonymous.send('POST', `${bin}/shared/restore`)).status], [403, 401])
  assert.equal((await beto.send('POST', `${bin}/shared/restore`)).status, 404)

  const restored = await ana.send('POST', `${bin}/shared/restore`)
  assert.deepEqual([restored.status, restored.body], [200, before])
  assert.deepEqual([(await carla.send('GET', path)).status, (await beto.send('GET', path)).body.access, (await anonymous.send('GET', path)).status], [200, 'edit', 200])
  assert.deepEqual([(await ana.send('GET', bin)).body, (await ana.send('POST', `${bin}/shared/restore`)).status], [[], 404])
})

test('the password of a deleted project does not open it', async () => {
  const { admin, anonymous } = await cast()
  await admin.send('PATCH', path, { password: 'chart 24 north' })
  assert.equal((await anonymous.send('POST', `${path}/unlock`, { password: 'chart 24 north' })).status, 204)
  await admin.send('DELETE', path)
  assert.deepEqual([(await anonymous.send('GET', path)).status, (await anonymous.send('POST', `${path}/unlock`, { password: 'chart 24 north' })).status], [401, 422])
  await admin.send('POST', `${bin}/shared/restore`)
  assert.equal((await anonymous.send('GET', path)).status, 200)
})

test('its address is kept while it is in the bin', async () => {
  const { ana } = await cast()
  await ana.send('DELETE', path)
  assert.equal((await ana.send('POST', '/api/projects', { name: 'Shared', bounds: [-88, 15, -87, 16] })).body.slug, 'shared-2')
})

test('after 30 days it is deleted for good, with everything it has', async () => {
  const { admin } = await cast()
  await addProject(pool, 'in-use')
  await deletedAgo(29)
  await emptyRecycleBin(pool)
  assert.deepEqual((await admin.send('GET', bin)).body.map(({ daysLeft }: { daysLeft: number }) => daysLeft), [1])
  await deletedAgo(30)
  // It cannot be restored even if it was not emptied yet.
  assert.deepEqual([(await admin.send('GET', bin)).body, (await admin.send('POST', `${bin}/shared/restore`)).status], [[], 404])
  await emptyRecycleBin(pool)
  const { rows: [left] } = await pool.query(`SELECT (SELECT array_agg(slug) FROM projects) AS projects,
    (SELECT array_agg(project_slug) FROM layers) AS layers, (SELECT count(*)::int FROM project_access) AS access`)
  assert.deepEqual(left, { projects: ['in-use'], layers: ['in-use'], access: 0 })
})
