import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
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
const password = 'chart 24 north'

async function cast() {
  await addProject(pool, 'shared')
  await addProject(pool, 'other')
  const admin = await api.account('admin', 'admin@visor.test')
  assert.equal((await admin.send('PATCH', path, { password })).body.hasPassword, true)
  return { admin, guest: api.client() }
}
const unlock = (send: ReturnType<typeof api.client>, value: unknown = password) => send('POST', `${path}/unlock`, { password: value })

test('the password opens the project for viewing, without an account', async () => {
  const { guest } = await cast()
  const closed = await guest('GET', path)
  assert.deepEqual([closed.status, closed.body.needsPassword, closed.body.name], [403, true, undefined])
  assert.equal((await guest('GET', `${path}/layers/area/geojson`)).status, 403)
  assert.deepEqual([(await unlock(guest, 'something else')).status, (await guest('GET', path)).status], [422, 403])

  const opened = await unlock(guest, ` ${password} `)
  assert.equal(opened.status, 204)
  assert.match(opened.headers.getSetCookie()[0], /^viewer_map_shared=[\w-]{43}; Max-Age=2592000; Path=\/; .*HttpOnly; SameSite=Lax$/)
  const { body: project } = await guest('GET', path)
  assert.deepEqual([project.access, project.canManage, project.layers.length], ['view', false, 1])
  assert.equal((await guest('GET', `${path}/layers/area/geojson`)).status, 200)

  // It opens nothing else, and it does not list the project.
  assert.equal((await guest('GET', '/api/projects/other')).status, 401)
  assert.deepEqual((await guest('GET', '/api/projects')).body, [])
  for (const [method, route] of [['PATCH', path], ['DELETE', path], ['GET', `${path}/access`], ['GET', `${path}/icons`], ['GET', `${path}/layers/area/fields`]]) {
    assert.equal((await guest(method, route, method === 'PATCH' ? { name: 'No' } : undefined)).status, 401, `${method} ${route}`)
  }
})

test('an account without access can use the password, and only views', async () => {
  const { guest } = await cast()
  await unlock(guest)
  const cookie = (await unlock(guest)).headers.getSetCookie()[0].split(';')[0]
  const outsider = await api.account('web_editor', 'outsider@visor.test')
  assert.equal((await outsider.send('GET', path)).body.needsPassword, true)
  assert.equal((await outsider.send('GET', '/api/projects/other')).status, 404)
  const session = (await api.signIn(api.client(), outsider.email)).headers.getSetCookie()[0].split(';')[0]
  const both = { cookie: `${session}; ${cookie}` }
  assert.equal((await outsider.send('GET', path, undefined, both)).body.access, 'view')
  assert.equal((await outsider.send('PATCH', path, { name: 'No' }, both)).status, 404)
  // Whoever has access does not need it.
  await grant(pool, 'shared', outsider.id, 'edit')
  assert.equal((await outsider.send('GET', path)).body.access, 'edit')
})

test('changing or removing the password closes the project to everyone who used it', async () => {
  const { admin, guest } = await cast()
  await unlock(guest)
  await admin.send('PATCH', path, { name: 'Renamed' })
  assert.equal((await guest('GET', path)).body.name, 'Renamed')
  await admin.send('PATCH', path, { password: 'another one 25' })
  assert.deepEqual([(await guest('GET', path)).status, (await unlock(guest)).status, (await unlock(guest, 'another one 25')).status], [403, 422, 204])
  assert.equal((await admin.send('PATCH', path, { password: null })).body.hasPassword, false)
  assert.deepEqual([(await guest('GET', path)).status, (await unlock(guest, 'another one 25')).status], [401, 422])
})

test('a project is public or has a password, never both', async () => {
  const { admin, guest } = await cast()
  const state = async (changes: object) => {
    const { status, body } = await admin.send('PATCH', path, changes)
    return status === 200 ? [body.public, body.hasPassword] : status
  }
  assert.deepEqual(await state({ public: true }), [true, false])
  assert.equal((await guest('GET', path)).status, 200)
  assert.deepEqual(await state({ password }), [false, true])
  assert.deepEqual(await state({ public: false }), [false, true])
  assert.equal(await state({ public: true, password }), 422)
  for (const wrong of ['short', '       1       ', 'a'.repeat(129), 12345678, '']) assert.equal(await state({ password: wrong }), 422, String(wrong))
  const { rows: [{ view_password: saved }] } = await pool.query("SELECT view_password FROM projects WHERE slug = 'shared'")
  assert.match(saved, /^scrypt-v1\$/)
})

test('only an Admin or the creator sets the password', async () => {
  await cast()
  const editor = await api.account('web_editor', 'editor@visor.test')
  await grant(pool, 'shared', editor.id, 'edit')
  assert.equal((await editor.send('PATCH', path, { password })).status, 403)
  assert.equal((await editor.send('PATCH', path, { password: null })).status, 403)
  await pool.query("UPDATE projects SET created_by = $1 WHERE slug = 'shared'", [editor.id])
  assert.equal((await editor.send('PATCH', path, { password: null })).body.hasPassword, false)
})

test('guessing the password is limited, and the answer does not say which projects exist', async () => {
  const { guest } = await cast()
  assert.deepEqual((await guest('POST', '/api/projects/missing/unlock', { password })).body, (await unlock(guest, 'wrong password')).body)
  for (let attempt = 0; attempt < 7; attempt++) assert.equal((await unlock(guest, 'wrong password')).status, 422)
  const blocked = await unlock(guest)
  assert.deepEqual([blocked.status, Number(blocked.headers.get('retry-after')) > 0], [429, true])
  assert.equal((await guest('POST', `${path}/unlock`, { password }, { origin: 'https://elsewhere.test' })).status, 403)
  assert.equal((await guest('POST', '/api/projects/%00/unlock', { password })).status, 404)
})
