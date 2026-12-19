import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { createAdmin } from '../src/admin.ts'
import { migrate } from '../src/migrations.ts'
import { addProject, freshDatabase, grant, origin, password, startApi } from './support.ts'

let pool: pg.Pool
let api: Awaited<ReturnType<typeof startApi>>

before(async () => {
  pool = await freshDatabase()
  api = await startApi(pool)
})
beforeEach(async () => {
  await pool.query('TRUNCATE users, projects, login_limits CASCADE')
})
after(async () => {
  await api?.close()
  await pool?.end()
})

async function cast() {
  await addProject(pool, 'propio')
  await addProject(pool, 'ajeno')
  const admin = await api.account('admin', 'admin@visor.test')
  const editor = await api.account('web_editor', 'editor@visor.test')
  const viewer = await api.account('viewer', 'viewer@visor.test')
  const outsider = await api.account('viewer', 'otro@visor.test')
  await grant(pool, 'propio', editor.id, 'edit')
  await grant(pool, 'propio', viewer.id, 'view')
  return { admin, editor, viewer, outsider, anonymous: { send: api.client() } }
}

test('health is public', async () => {
  assert.deepEqual((await api.client()('GET', '/api/health')).body, { status: 'ok', db: 'ok' })
})

test('every project route applies the same permission', async () => {
  const people = await cast()
  const bounds = [-88, 15, -87, 16]
  const unknown = '00000000-0000-4000-8000-000000000000'
  //                                                            anonymous admin editor viewer outsider
  const matrix: [string, string, unknown, number[]][] = [
    ['GET', '/api/projects', undefined,                           [401, 200, 200, 200, 200]],
    ['GET', '/api/projects/propio', undefined,                    [401, 200, 200, 200, 404]],
    ['GET', '/api/projects/ajeno', undefined,                     [401, 200, 404, 404, 404]],
    ['GET', '/api/projects/propio/layers/area/geojson', undefined, [401, 200, 200, 200, 404]],
    ['GET', '/api/projects/ajeno/layers/area/geojson', undefined, [401, 200, 404, 404, 404]],
    ['PATCH', '/api/projects/propio', { name: 'Nuevo' },          [401, 200, 200, 403, 404]],
    ['PATCH', '/api/projects/ajeno', { name: 'Nuevo' },           [401, 200, 404, 404, 404]],
    ['POST', '/api/projects', { name: 'Otro', bounds },           [401, 201, 201, 403, 403]],
    ['PATCH', '/api/projects/propio/layers/area', { name: 'Área' }, [401, 200, 200, 403, 404]],
    ['PATCH', '/api/projects/ajeno/layers/area', { name: 'Área' }, [401, 200, 404, 404, 404]],
    ['PUT', '/api/projects/propio/layers/order', { ids: ['area'] }, [401, 200, 200, 403, 404]],
    ['PUT', '/api/projects/ajeno/layers/order', { ids: ['area'] }, [401, 200, 404, 404, 404]],
    ['GET', '/api/projects/propio/layers/area/fields', undefined, [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/ajeno/layers/area/fields', undefined,  [401, 200, 404, 404, 404]],
    ['DELETE', '/api/projects/propio/layers/no-existe', undefined, [401, 404, 404, 403, 404]],
    ['DELETE', '/api/projects/ajeno/layers/area', undefined,      [401, 200, 404, 404, 404]],
    ['POST', '/api/projects/propio/imports?name=a.txt', undefined, [401, 422, 422, 403, 404]],
    ['POST', '/api/projects/ajeno/imports?name=a.txt', undefined, [401, 422, 404, 404, 404]],
    ['GET', '/api/projects/propio/access', undefined,             [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/ajeno/access', undefined,              [401, 200, 404, 404, 404]],
    ['POST', '/api/projects/propio/access', { email: 'viewer@visor.test', access: 'view' }, [401, 200, 200, 403, 404]],
    ['POST', '/api/projects/ajeno/access', { email: 'editor@visor.test', access: 'view' }, [401, 404, 404, 404, 404]],
    ['DELETE', `/api/projects/propio/access/${unknown}`, undefined, [401, 404, 404, 403, 404]],
    ['DELETE', `/api/projects/ajeno/access/${unknown}`, undefined, [401, 404, 404, 404, 404]],
    ['GET', '/api/users', undefined,                              [401, 200, 403, 403, 403]],
    ['POST', '/api/users', {},                                    [401, 422, 403, 403, 403]],
    ['PATCH', `/api/users/${unknown}`, { active: false },         [401, 404, 403, 403, 403]],
  ]
  const order = [people.anonymous, people.admin, people.editor, people.viewer, people.outsider]
  for (const [method, path, body, expected] of matrix) {
    const actual = []
    for (const { send } of order) actual.push((await send(method, path, body)).status)
    assert.deepEqual(actual, expected, `${method} ${path}`)
  }
})

test('the catalog lists only accessible projects and says which can be edited', async () => {
  const { admin, editor, viewer, outsider } = await cast()
  const list = async ({ send }: typeof admin) =>
    (await send('GET', '/api/projects')).body.map((entry: any) => [entry.slug, entry.access])
  assert.deepEqual(await list(admin), [['ajeno', 'edit'], ['propio', 'edit']])
  assert.deepEqual(await list(editor), [['propio', 'edit']])
  assert.deepEqual(await list(viewer), [['propio', 'view']])
  assert.deepEqual(await list(outsider), [])
  const detail = (await viewer.send('GET', '/api/projects/propio')).body
  assert.equal(detail.access, 'view')
  assert.deepEqual(detail.layers, [{ id: 'area', name: 'Área', visible: true, style: { color: '#00a2ff', fillOpacity: 0.2, outline: 'none' } }])
})

test('an editor creates, configures and shares a project', async () => {
  const { editor, outsider } = await cast()
  const created = await editor.send('POST', '/api/projects', { name: ' Aviación Ñandú ', bounds: [-88, 15, -87, 16] })
  assert.deepEqual(created.body, { slug: 'aviacion-nandu', name: 'Aviación Ñandú', access: 'edit', bounds: [-88, 15, -87, 16], notice: '', layers: [] })
  assert.equal((await editor.send('POST', '/api/projects', { name: 'Aviación Ñandú', bounds: [-88, 15, -87, 16] })).body.slug, 'aviacion-nandu-2')
  assert.equal((await editor.send('POST', '/api/projects', { name: '東京', bounds: [139, 35, 140, 36] })).body.slug, 'proyecto')

  const path = '/api/projects/aviacion-nandu'
  const renamed = await editor.send('PATCH', path, { name: 'Otro nombre', bounds: [-90, 13, -83, 17] })
  assert.equal(renamed.body.slug, 'aviacion-nandu')
  assert.deepEqual((await editor.send('GET', path)).body, renamed.body)

  const shared = await editor.send('POST', `${path}/access`, { email: 'OTRO@visor.test', access: 'view' })
  assert.deepEqual(shared.body, { id: outsider.id, name: outsider.email, email: outsider.email, access: 'view' })
  assert.equal((await outsider.send('GET', path)).status, 200)
  assert.equal((await editor.send('GET', `${path}/access`)).body.length, 2)
  assert.equal((await editor.send('DELETE', `${path}/access/${outsider.id}`)).status, 204)
  assert.equal((await outsider.send('GET', path)).status, 404)
})

test('a project shows its notice and can remove it', async () => {
  const { editor, viewer } = await cast()
  const path = '/api/projects/propio'
  const saved = await editor.send('PATCH', path, { notice: '  No operacional.\r\n\r\n<b>AHAC</b>  ' })
  assert.equal(saved.body.notice, 'No operacional.\n\n<b>AHAC</b>')
  assert.equal((await viewer.send('GET', path)).body.notice, saved.body.notice)
  // Cambiar otra cosa no borra el aviso.
  assert.equal((await editor.send('PATCH', path, { name: 'Otro' })).body.notice, saved.body.notice)
  for (const notice of [5, null, 'x'.repeat(2001), 'a\0b', '\ud800']) {
    assert.equal((await editor.send('PATCH', path, { notice })).status, 422, JSON.stringify(notice))
  }
  assert.equal((await editor.send('PATCH', path, { notice: ' ' })).body.notice, '')
})

test('styles saved before this version keep their outline', async () => {
  await cast()
  await pool.query("UPDATE layers SET style = '{\"color\":\"#00a2ff\",\"fillOpacity\":0.2,\"dashed\":true}' WHERE project_slug = 'propio'")
  await pool.query("UPDATE layers SET style = '{\"color\":\"#00a2ff\",\"fillOpacity\":0.2}' WHERE project_slug = 'ajeno'")
  await pool.query("ALTER TABLE projects DROP COLUMN notice; DELETE FROM schema_migrations WHERE name LIKE '004%'")
  await migrate(pool)
  const { rows } = await pool.query('SELECT style FROM layers ORDER BY project_slug DESC')
  assert.deepEqual(rows.map(({ style }) => style), ['dashed', 'none'].map((outline) => ({ color: '#00a2ff', fillOpacity: 0.2, outline })))
})

test('invalid project data is rejected', async () => {
  const { editor } = await cast()
  for (const bounds of [undefined, [1, 2, 3], [-87, 15, -88, 16], [-88, 16, -87, 15], [-181, 15, -87, 16], [-88, 15, -87, 91], ['-88', 15, -87, 16]]) {
    assert.equal((await editor.send('POST', '/api/projects', { name: 'X', bounds })).status, 422, JSON.stringify(bounds))
  }
  for (const name of ['', '  ', 'a\nb', 'x'.repeat(121), 5]) {
    assert.equal((await editor.send('PATCH', '/api/projects/propio', { name })).status, 422)
  }
  assert.equal((await editor.send('PATCH', '/api/projects/propio', {})).status, 422)
  assert.equal((await editor.send('GET', '/api/projects/%00')).status, 404)
  assert.equal((await editor.send('GET', '/api/projects/propio/layers/%00/geojson')).status, 404)
})

test('only Admin assigns editors, and access must match the role of the account', async () => {
  const { admin, editor, viewer } = await cast()
  const second = await api.account('web_editor', 'segundo@visor.test')
  const path = '/api/projects/propio/access'
  assert.equal((await editor.send('POST', path, { email: second.email, access: 'edit' })).status, 403)
  assert.equal((await editor.send('POST', path, { email: second.email, access: 'view' })).status, 404)
  assert.equal((await admin.send('POST', path, { email: viewer.email, access: 'edit' })).status, 404)
  assert.equal((await admin.send('POST', path, { email: viewer.email, access: 'root' })).status, 422)
  assert.equal((await admin.send('POST', path, { email: second.email, access: 'edit' })).status, 200)
  assert.equal((await second.send('PATCH', '/api/projects/propio', { name: 'Compartido' })).status, 200)
  assert.equal((await second.send('DELETE', `${path}/${editor.id}`)).status, 403)
  assert.equal((await admin.send('DELETE', `${path}/${editor.id}`)).status, 204)
  assert.equal((await editor.send('GET', '/api/projects/propio')).status, 404)
})

test('a demoted editor can only view, and does not regain editing when promoted again', async () => {
  const { admin, editor } = await cast()
  await admin.send('PATCH', `/api/users/${editor.id}`, { role: 'viewer' })
  assert.equal((await editor.send('GET', '/api/projects/propio')).body.access, 'view')
  assert.equal((await editor.send('PATCH', '/api/projects/propio', { name: 'No' })).status, 403)
  await admin.send('PATCH', `/api/users/${editor.id}`, { role: 'web_editor' })
  assert.equal((await editor.send('GET', '/api/projects/propio')).body.access, 'view')
})

test('expired sessions and deactivated accounts lose access at once', async () => {
  const { admin, viewer, outsider } = await cast()
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [outsider.id])
  assert.equal((await outsider.send('GET', '/api/projects')).status, 401)
  assert.equal((await admin.send('PATCH', `/api/users/${viewer.id}`, { active: false })).status, 200)
  assert.equal((await viewer.send('GET', '/api/projects/propio/layers/area/geojson')).status, 401)
  assert.equal((await viewer.send('POST', '/api/auth/login', { email: viewer.email, password })).status, 401)
  await admin.send('PATCH', `/api/users/${viewer.id}`, { active: true })
  assert.equal((await viewer.send('GET', '/api/projects')).status, 401)
})

test('at least one Admin stays active, even with simultaneous changes', async () => {
  const { admin } = await cast()
  for (const change of [{ active: false }, { role: 'viewer' }]) {
    assert.equal((await admin.send('PATCH', `/api/users/${admin.id}`, change)).status, 409)
  }
  const second = await api.account('admin', 'admin2@visor.test')
  const replies = await Promise.all([
    admin.send('PATCH', `/api/users/${admin.id}`, { role: 'viewer' }),
    second.send('PATCH', `/api/users/${second.id}`, { active: false }),
  ])
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409])
})

test('Admin creates accounts and resets passwords', async () => {
  const { admin } = await cast()
  const input = { email: 'Nueva@Visor.test', name: 'Nueva', role: 'viewer', password }
  const created = await admin.send('POST', '/api/users', input)
  assert.equal(created.status, 201)
  assert.deepEqual(Object.keys(created.body).sort(), ['active', 'email', 'id', 'name', 'role'])
  assert.equal((await admin.send('POST', '/api/users', input)).status, 409)
  for (const bad of [{ email: 'x' }, { name: '' }, { role: 'root' }, { password: 'corta' }]) {
    assert.equal((await admin.send('POST', '/api/users', { ...input, email: 'b@visor.test', ...bad })).status, 422)
  }
  const send = api.client()
  assert.equal((await send('POST', '/api/auth/login', { email: input.email, password })).status, 200)
  await admin.send('PATCH', `/api/users/${created.body.id}`, { password: 'otra clave temporal' })
  assert.equal((await send('GET', '/api/projects')).status, 401)
  assert.equal((await send('POST', '/api/auth/login', { email: input.email, password })).status, 401)
  assert.equal((await send('POST', '/api/auth/login', { email: input.email, password: 'otra clave temporal' })).status, 200)
})

test('changing your own password closes your other sessions', async () => {
  const { viewer } = await cast()
  const other = api.client()
  await other('POST', '/api/auth/login', { email: viewer.email, password })
  const change = (current: string, next: string) => viewer.send('POST', '/api/auth/password', { current, password: next })
  assert.equal((await change('equivocada del todo', 'clave nueva y larga')).status, 422)
  assert.equal((await change(password, 'corta')).status, 422)
  assert.equal((await change(password, 'clave nueva y larga')).status, 204)
  assert.equal((await viewer.send('GET', '/api/projects')).status, 200)
  assert.equal((await other('GET', '/api/projects')).status, 401)
  assert.equal((await api.client()('POST', '/api/auth/password', { current: password, password })).status, 401)
})

test('login, session and logout', async () => {
  const { viewer } = await cast()
  const send = api.client()
  assert.deepEqual((await send('GET', '/api/auth/session')).body, { user: null })
  const reply = await send('POST', '/api/auth/login', { email: ' VIEWER@visor.test ', password })
  assert.match(reply.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/)
  assert.deepEqual((await send('GET', '/api/auth/session')).body.user, { id: viewer.id, name: viewer.email, role: 'viewer' })
  const { rows } = await pool.query('SELECT token_hash FROM sessions')
  const token = reply.headers.get('set-cookie')!.match(/=([^;]+)/)![1]
  assert.ok(rows.every(({ token_hash }) => token_hash !== token))
  assert.equal((await send('POST', '/api/auth/logout')).status, 204)
  assert.equal((await send('GET', '/api/projects')).status, 401)
})

test('repeated failed logins are throttled', async () => {
  await cast()
  const send = api.client()
  const statuses = []
  for (let i = 0; i < 9; i++) {
    statuses.push((await send('POST', '/api/auth/login', { email: 'viewer@visor.test', password: 'equivocada del todo' })).status)
  }
  assert.deepEqual(statuses, [...Array(8).fill(401), 429])
  assert.equal((await send('POST', '/api/auth/login', { email: 'viewer@visor.test', password })).status, 429)
})

test('writes from another origin are refused', async () => {
  const { admin } = await cast()
  for (const foreign of ['http://malo.test', 'null', '']) {
    assert.equal((await admin.send('PATCH', '/api/projects/propio', { name: 'X' }, { origin: foreign })).status, 403)
  }
  assert.equal((await admin.send('PATCH', '/api/projects/propio', { name: 'X' }, { origin })).status, 200)
})

test('responses are not reused after access is withdrawn', async () => {
  const { viewer, editor } = await cast()
  assert.equal((await viewer.send('GET', '/api/projects/propio')).headers.get('cache-control'), 'no-store')
  const path = '/api/projects/propio/layers/area/geojson'
  const layer = await viewer.send('GET', path)
  assert.match(layer.headers.get('content-type')!, /^application\/geo\+json/)
  assert.equal(layer.headers.get('cache-control'), 'private, no-cache')
  const etag = layer.headers.get('etag')!
  // fetch adds "Cache-Control: no-cache" to conditional requests, which disables 304 in Express.
  const conditional = { 'if-none-match': etag, 'cache-control': 'max-age=0' }
  assert.equal((await viewer.send('GET', path, undefined, conditional)).status, 304)
  await editor.send('DELETE', `/api/projects/propio/access/${viewer.id}`)
  assert.equal((await viewer.send('GET', path, undefined, conditional)).status, 404)
})

test('malformed bodies give a client error', async () => {
  const { admin } = await cast()
  assert.equal((await admin.send('POST', '/api/projects', [])).status, 400)
  assert.equal((await admin.send('PATCH', '/api/users/no-es-uuid', { active: true })).status, 400)
  assert.equal((await admin.send('GET', '/api/nada')).status, 404)
})

test('the first Admin is created once', async () => {
  const input = { email: 'Primero@visor.test', password, name: undefined }
  assert.equal(await createAdmin(pool, input), true)
  assert.equal(await createAdmin(pool, { ...input, email: 'segundo@visor.test' }), false)
  assert.equal((await api.client()('POST', '/api/auth/login', { email: 'primero@visor.test', password })).status, 200)
  await pool.query('TRUNCATE users CASCADE')
  await assert.rejects(createAdmin(pool, { ...input, password: 'corta' }))
})
