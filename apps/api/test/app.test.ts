import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { createAdmin } from '../src/admin.ts'
import { addressKey } from '../src/auth.ts'
import { readConfig, refuseSuperuser } from '../src/config.ts'
import { migrate } from '../src/migrations.ts'
import { passwordHash } from '../src/password.ts'
import { addProject, freshDatabase, grant, origin, password, secretKey, startApi } from './support.ts'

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
  await addProject(pool, 'shared')
  await addProject(pool, 'other')
  const admin = await api.account('admin', 'admin@visor.test')
  const editor = await api.account('web_editor', 'editor@visor.test')
  const viewer = await api.account('viewer', 'viewer@visor.test')
  const outsider = await api.account('viewer', 'outsider@visor.test')
  await grant(pool, 'shared', editor.id, 'edit')
  await grant(pool, 'shared', viewer.id, 'view')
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
    ['GET', '/api/projects', undefined,                           [200, 200, 200, 200, 200]],
    ['GET', '/api/projects/shared', undefined,                    [401, 200, 200, 200, 404]],
    ['GET', '/api/projects/other', undefined,                     [401, 200, 404, 404, 404]],
    ['GET', '/api/projects/shared/layers/area/geojson', undefined, [401, 200, 200, 200, 404]],
    ['GET', '/api/projects/other/layers/area/geojson', undefined, [401, 200, 404, 404, 404]],
    ['PATCH', '/api/projects/shared', { name: 'New' },          [401, 200, 200, 403, 404]],
    ['PATCH', '/api/projects/other', { name: 'New' },           [401, 200, 404, 404, 404]],
    ['POST', '/api/projects', { name: 'Another', bounds },           [401, 201, 201, 403, 403]],
    ['PATCH', '/api/projects/shared/layers/area', { name: 'Área' }, [401, 200, 200, 403, 404]],
    ['PATCH', '/api/projects/other/layers/area', { name: 'Área' }, [401, 200, 404, 404, 404]],
    ['PUT', '/api/projects/shared/layers/order', { ids: ['area'] }, [401, 200, 200, 403, 404]],
    ['PUT', '/api/projects/other/layers/order', { ids: ['area'] }, [401, 200, 404, 404, 404]],
    ['PATCH', `/api/projects/shared/groups/${unknown}`, { name: 'x' }, [401, 404, 404, 403, 404]],
    ['PATCH', `/api/projects/other/groups/${unknown}`, { name: 'x' }, [401, 404, 404, 404, 404]],
    ['GET', '/api/projects/shared/layers/area/fields', undefined, [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/other/layers/area/fields', undefined,  [401, 200, 404, 404, 404]],
    ['GET', '/api/projects/shared/layers/area/attributes', undefined, [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/other/layers/area/attributes', undefined, [401, 200, 404, 404, 404]],
    ['DELETE', '/api/projects/shared/layers/missing', undefined, [401, 404, 404, 403, 404]],
    ['DELETE', '/api/projects/other/layers/area', undefined,      [401, 200, 404, 404, 404]],
    ['POST', '/api/projects/shared/imports?name=a.txt', undefined, [401, 422, 422, 403, 404]],
    ['POST', '/api/projects/other/imports?name=a.txt', undefined, [401, 422, 404, 404, 404]],
    ['GET', '/api/projects/shared/icons', undefined,              [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/other/icons', undefined,               [401, 200, 404, 404, 404]],
    ['GET', `/api/projects/shared/icons/${unknown}`, undefined,   [401, 404, 404, 404, 404]],
    ['POST', '/api/projects/shared/icons', { icons: [] },         [401, 422, 422, 403, 404]],
    ['POST', '/api/projects/other/icons', { icons: [] },          [401, 422, 404, 404, 404]],
    ['DELETE', `/api/projects/shared/icons/${unknown}`, undefined, [401, 404, 404, 403, 404]],
    ['DELETE', `/api/projects/other/icons/${unknown}`, undefined, [401, 404, 404, 404, 404]],
    ['GET', '/api/projects/shared/comments', undefined,           [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/other/comments', undefined,            [401, 200, 404, 404, 404]],
    ['POST', '/api/projects/shared/comments', {},                 [401, 400, 400, 403, 404]],
    ['POST', '/api/projects/other/comments', {},                  [401, 400, 404, 404, 404]],
    ['PATCH', `/api/projects/shared/comments/${unknown}`, { text: 'x' }, [401, 404, 404, 403, 404]],
    ['DELETE', `/api/projects/shared/comments/${unknown}`, undefined, [401, 404, 404, 403, 404]],
    ['DELETE', `/api/projects/other/comments/${unknown}`, undefined, [401, 404, 404, 404, 404]],
    ['GET', '/api/projects/shared/access', undefined,             [401, 200, 200, 403, 404]],
    ['GET', '/api/projects/other/access', undefined,              [401, 200, 404, 404, 404]],
    ['POST', '/api/projects/shared/access', { email: 'viewer@visor.test', access: 'view' }, [401, 200, 200, 403, 404]],
    ['POST', '/api/projects/other/access', { email: 'nobody@visor.test', access: 'view' }, [401, 404, 404, 404, 404]],
    ['DELETE', `/api/projects/shared/access/${unknown}`, undefined, [401, 404, 404, 403, 404]],
    ['DELETE', `/api/projects/other/access/${unknown}`, undefined, [401, 404, 404, 404, 404]],
    ['GET', '/api/users', undefined,                              [401, 200, 403, 403, 403]],
    ['GET', '/api/users/overview', undefined,                     [401, 200, 403, 403, 403]],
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

test('without an account only public projects can be read, and nothing can be changed', async () => {
  const { admin, outsider, anonymous } = await cast()
  const path = '/api/projects/shared'
  assert.deepEqual((await anonymous.send('GET', '/api/projects')).body, [])
  assert.equal((await admin.send('PATCH', path, { public: true })).body.public, true)

  const { body: project } = await anonymous.send('GET', path)
  assert.deepEqual([project.access, project.canManage, project.public, project.layers.length], ['view', false, true, 1])
  assert.equal((await anonymous.send('GET', `${path}/layers/area/geojson`)).status, 200)
  // A private project looks the same as one that does not exist.
  const [hidden, missing] = [await anonymous.send('GET', '/api/projects/other'), await anonymous.send('GET', '/api/projects/missing')]
  assert.deepEqual([hidden.status, hidden.body], [missing.status, missing.body])
  assert.equal((await anonymous.send('GET', '/api/projects/other/layers/area/geojson')).status, 401)
  for (const [method, route, body] of [
    ['PATCH', path, { name: 'x' }], ['DELETE', path], ['GET', `${path}/access`], ['POST', `${path}/access`, {}],
    ['GET', `${path}/layers/area/fields`], ['PATCH', `${path}/layers/area`, { name: 'x' }], ['DELETE', `${path}/layers/area`],
    ['PUT', `${path}/layers/order`, { ids: ['area'] }], ['POST', `${path}/imports?name=a.kml`], ['POST', '/api/projects', {}],
    ['GET', '/api/users'], ['GET', '/api/auth/two-factor'],
  ] as [string, string, unknown?][]) {
    assert.equal((await anonymous.send(method, route, body)).status, 401, `${method} ${route}`)
  }

  // An account without its own access can see it too, but not edit it.
  assert.equal((await outsider.send('GET', path)).body.access, 'view')
  assert.equal((await outsider.send('PATCH', path, { name: 'x' })).status, 403)

  await admin.send('PATCH', path, { public: false })
  assert.equal((await anonymous.send('GET', path)).status, 401)
  assert.equal((await anonymous.send('GET', `${path}/layers/area/geojson`)).status, 401)
  assert.equal((await outsider.send('GET', path)).status, 404)
})

test('a public project opens from its link, but only its people have it in their list', async () => {
  const { admin, editor, viewer, outsider, anonymous } = await cast()
  for (const slug of ['shared', 'other']) await admin.send('PATCH', `/api/projects/${slug}`, { public: true })
  const list = async ({ send }: Pick<typeof admin, 'send'>) => (await send('GET', '/api/projects')).body.map(({ slug }: any) => slug)
  assert.deepEqual(await list(anonymous), [])
  assert.deepEqual(await list(outsider), [])
  assert.deepEqual(await list(viewer), ['shared'])
  assert.deepEqual(await list(editor), ['shared'])
  assert.deepEqual(await list(admin), ['other', 'shared'])
  for (const { send } of [anonymous, outsider, viewer, editor]) {
    assert.equal((await send('GET', '/api/projects/other')).body.access, 'view')
    assert.equal((await send('GET', '/api/projects/other/layers/area/geojson')).status, 200)
  }
})

test('only Admin or its creator can publish a project', async () => {
  const { admin, editor, viewer } = await cast()
  // The "shared" project was shared with editor, who did not create it.
  assert.equal((await editor.send('PATCH', '/api/projects/shared', { public: true })).status, 403)
  assert.equal((await editor.send('PATCH', '/api/projects/shared', { public: false, name: 'Another' })).status, 403)
  assert.equal((await viewer.send('PATCH', '/api/projects/shared', { public: true })).status, 403)
  const { body: own } = await editor.send('POST', '/api/projects', { name: 'Mine', bounds: [-88, 15, -87, 16] })
  assert.equal(own.public, false)
  assert.equal((await editor.send('PATCH', `/api/projects/${own.slug}`, { public: true })).body.public, true)
  assert.equal((await editor.send('PATCH', `/api/projects/${own.slug}`, { name: 'Mine 2' })).body.public, true)
  for (const value of ['true', 1, null]) {
    assert.equal((await admin.send('PATCH', '/api/projects/shared', { public: value })).status, 422, String(value))
  }
})

test('the catalog lists only accessible projects and says which can be edited', async () => {
  const { admin, editor, viewer, outsider } = await cast()
  const list = async ({ send }: typeof admin) =>
    (await send('GET', '/api/projects')).body.map((entry: any) => [entry.slug, entry.access])
  assert.deepEqual(await list(admin), [['other', 'edit'], ['shared', 'edit']])
  assert.deepEqual(await list(editor), [['shared', 'edit']])
  assert.deepEqual(await list(viewer), [['shared', 'view']])
  assert.deepEqual(await list(outsider), [])
  const detail = (await viewer.send('GET', '/api/projects/shared')).body
  assert.equal(detail.access, 'view')
  assert.deepEqual(detail.layers, [{ id: 'area', name: 'Área', visible: true, group: null, shapes: [], hiddenFields: [], table: false, style: { color: '#00a2ff', fillOpacity: 0.2, outline: 'none' } }])
})

test('an editor creates, configures and shares a project', async () => {
  const { editor, outsider } = await cast()
  const created = await editor.send('POST', '/api/projects', { name: ' Aviación Ñandú ', bounds: [-88, 15, -87, 16] })
  assert.deepEqual(created.body, { slug: 'aviacion-nandu', name: 'Aviación Ñandú', access: 'edit', canManage: true, public: false, hasPassword: false, bounds: [-88, 15, -87, 16], notice: '', noticeShown: true, basemap: 'streets', background: '#ffffff', selectionColor: '#00fafe', layers: [], groups: [], icons: [] })
  assert.equal((await editor.send('POST', '/api/projects', { name: 'Aviación Ñandú', bounds: [-88, 15, -87, 16] })).body.slug, 'aviacion-nandu-2')
  assert.equal((await editor.send('POST', '/api/projects', { name: '東京', bounds: [139, 35, 140, 36] })).body.slug, 'proyecto')

  const path = '/api/projects/aviacion-nandu'
  const renamed = await editor.send('PATCH', path, { name: 'Another name', bounds: [-90, 13, -83, 17] })
  assert.equal(renamed.body.slug, 'aviacion-nandu')
  assert.deepEqual((await editor.send('GET', path)).body, renamed.body)

  const shared = await editor.send('POST', `${path}/access`, { email: 'OUTSIDER@visor.test', access: 'view' })
  assert.deepEqual(shared.body, { id: outsider.id, name: outsider.email, email: outsider.email, access: 'view' })
  assert.equal((await outsider.send('GET', path)).status, 200)
  assert.equal((await editor.send('GET', `${path}/access`)).body.length, 2)
  assert.equal((await editor.send('DELETE', `${path}/access/${outsider.id}`)).status, 204)
  assert.equal((await outsider.send('GET', path)).status, 404)
})

test('a project shows its notice and can remove it', async () => {
  const { editor, viewer } = await cast()
  const path = '/api/projects/shared'
  const saved = await editor.send('PATCH', path, { notice: '  No operacional.\r\n\r\n<b>AHAC</b>  ' })
  assert.equal(saved.body.notice, 'No operacional.\n\n<b>AHAC</b>')
  assert.equal((await viewer.send('GET', path)).body.notice, saved.body.notice)
  // Changing something else does not clear the notice.
  assert.equal((await editor.send('PATCH', path, { name: 'Another' })).body.notice, saved.body.notice)
  for (const notice of [5, null, 'x'.repeat(2001), 'a\0b', '\ud800']) {
    assert.equal((await editor.send('PATCH', path, { notice })).status, 422, JSON.stringify(notice))
  }
  assert.equal((await editor.send('PATCH', path, { notice: ' ' })).body.notice, '')
})

test('a project keeps the color of the chosen feature', async () => {
  const { editor, viewer } = await cast()
  const path = '/api/projects/shared'
  assert.equal((await viewer.send('GET', path)).body.selectionColor, '#00fafe')
  assert.equal((await editor.send('PATCH', path, { selectionColor: '#FFCC00' })).body.selectionColor, '#ffcc00')
  assert.equal((await editor.send('PATCH', path, { name: 'Another' })).body.selectionColor, '#ffcc00')
  for (const selectionColor of [null, 5, 'red', '#fff', '#00fafe80']) {
    assert.equal((await editor.send('PATCH', path, { selectionColor })).status, 422, JSON.stringify(selectionColor))
  }
  assert.equal((await viewer.send('GET', path)).body.selectionColor, '#ffcc00')
})

test('a hidden notice keeps its text, and only who edits the project gets it', async () => {
  const { admin, editor, viewer, anonymous } = await cast()
  const path = '/api/projects/shared'
  await admin.send('PATCH', path, { notice: 'Not operational.', public: true })
  const read = async ({ send }: Pick<typeof admin, 'send'>) => {
    const { notice, noticeShown } = (await send('GET', path)).body
    return [notice, noticeShown]
  }
  assert.deepEqual(await read(viewer), ['Not operational.', true])
  assert.equal((await editor.send('PATCH', path, { noticeShown: false })).status, 200)
  for (const account of [admin, editor]) assert.deepEqual(await read(account), ['Not operational.', false])
  for (const account of [viewer, anonymous]) assert.deepEqual(await read(account), ['', false])
  // Changing something else does not show it again.
  assert.equal((await editor.send('PATCH', path, { name: 'Another' })).body.noticeShown, false)
  for (const noticeShown of [null, 1, 'true']) assert.equal((await editor.send('PATCH', path, { noticeShown })).status, 422, String(noticeShown))
  assert.equal((await viewer.send('PATCH', path, { noticeShown: true })).status, 403)
  await editor.send('PATCH', path, { noticeShown: true })
  assert.deepEqual(await read(viewer), ['Not operational.', true])
})

test('a project keeps the basemap it opens with', async () => {
  const { editor, viewer } = await cast()
  const path = '/api/projects/shared'
  const read = async () => {
    const { basemap, background } = (await viewer.send('GET', path)).body
    return [basemap, background]
  }
  assert.deepEqual(await read(), ['streets', '#ffffff'])
  assert.equal((await editor.send('PATCH', path, { basemap: 'none', background: '#1A2B3C' })).status, 200)
  assert.deepEqual(await read(), ['none', '#1a2b3c'])
  // Each one is kept when only the other changes.
  await editor.send('PATCH', path, { basemap: 'satellite' })
  assert.deepEqual(await read(), ['satellite', '#1a2b3c'])
  for (const basemap of ['dark', 'streets']) assert.equal((await editor.send('PATCH', path, { basemap })).body.basemap, basemap)
  for (const basemap of ['terrain', '', null, 1, 'toString']) assert.equal((await editor.send('PATCH', path, { basemap })).status, 422, String(basemap))
  for (const background of ['red', '#fff', null, 0]) assert.equal((await editor.send('PATCH', path, { background })).status, 422, String(background))
  assert.equal((await viewer.send('PATCH', path, { basemap: 'none' })).status, 403)
})

test('styles saved before this version keep their outline', async () => {
  await cast()
  await pool.query("UPDATE layers SET style = '{\"color\":\"#00a2ff\",\"fillOpacity\":0.2,\"dashed\":true}' WHERE project_slug = 'shared'")
  await pool.query("UPDATE layers SET style = '{\"color\":\"#00a2ff\",\"fillOpacity\":0.2}' WHERE project_slug = 'other'")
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
    assert.equal((await editor.send('PATCH', '/api/projects/shared', { name })).status, 422)
  }
  assert.equal((await editor.send('PATCH', '/api/projects/shared', {})).status, 422)
  assert.equal((await editor.send('GET', '/api/projects/%00')).status, 404)
  assert.equal((await editor.send('GET', '/api/projects/shared/layers/%00/geojson')).status, 404)
})

test('only Admin assigns editors, and access must match the role of the account', async () => {
  const { admin, editor, viewer } = await cast()
  const second = await api.account('web_editor', 'second@visor.test')
  const path = '/api/projects/shared/access'
  assert.equal((await editor.send('POST', path, { email: second.email, access: 'edit' })).status, 403)
  assert.equal((await admin.send('POST', path, { email: viewer.email, access: 'edit' })).status, 404)
  assert.equal((await admin.send('POST', path, { email: viewer.email, access: 'root' })).status, 422)
  assert.equal((await admin.send('POST', path, { email: second.email, access: 'edit' })).status, 200)
  assert.equal((await second.send('PATCH', '/api/projects/shared', { name: 'Shared' })).status, 200)
  assert.equal((await second.send('DELETE', `${path}/${editor.id}`)).status, 403)
  assert.equal((await admin.send('DELETE', `${path}/${editor.id}`)).status, 204)
  assert.equal((await editor.send('GET', '/api/projects/shared')).status, 404)
})

test('a demoted editor can only view, and does not regain editing when promoted again', async () => {
  const { admin, editor } = await cast()
  await admin.send('PATCH', `/api/users/${editor.id}`, { role: 'viewer' })
  assert.equal((await editor.send('GET', '/api/projects/shared')).body.access, 'view')
  assert.equal((await editor.send('PATCH', '/api/projects/shared', { name: 'No' })).status, 403)
  await admin.send('PATCH', `/api/users/${editor.id}`, { role: 'web_editor' })
  // A promotion requires signing in again.
  assert.equal((await editor.send('GET', '/api/projects/shared')).status, 401)
  await api.signIn(editor.send, editor.email)
  assert.equal((await editor.send('GET', '/api/projects/shared')).body.access, 'comment')
})

test('a Commentator views like a Viewer and can comment on what is shared with them', async () => {
  const { admin, editor, viewer } = await cast()
  const invited = await admin.send('POST', '/api/users', { email: 'invited@visor.test', role: 'commentator' })
  assert.deepEqual([invited.status, invited.body.role], [201, 'commentator'])
  const person = await api.account('commentator', 'person@visor.test')
  const shared = '/api/projects/shared'
  const accessOf = async ({ send }: typeof admin) => (await send('GET', shared)).body.access
  assert.equal((await person.send('GET', shared)).status, 404)

  // In a public project that was not shared with them, they are like anyone else.
  await admin.send('PATCH', shared, { public: true })
  assert.equal(await accessOf(person), 'view')
  await admin.send('PATCH', shared, { public: false })
  assert.equal((await editor.send('POST', `${shared}/access`, { email: person.email, access: 'view' })).status, 200)
  assert.deepEqual([await accessOf(person), await accessOf(viewer), await accessOf(editor)], ['comment', 'view', 'edit'])
  assert.equal((await person.send('PATCH', shared, { name: 'No' })).status, 403)
  assert.equal((await person.send('POST', '/api/projects', { name: 'Mine', bounds: [-88, 15, -87, 16] })).status, 403)
  assert.equal((await admin.send('POST', `${shared}/access`, { email: person.email, access: 'edit' })).status, 404)

  // Two-step verification is optional, as for a Viewer, and changing between both roles keeps the session.
  assert.deepEqual((await person.send('GET', '/api/auth/session')).body.user.pending, null)
  assert.equal((await person.send('GET', '/api/auth/two-factor')).body.required, false)
  await admin.send('PATCH', `/api/users/${viewer.id}`, { role: 'commentator' })
  assert.equal(await accessOf(viewer), 'comment')
  await admin.send('PATCH', `/api/users/${viewer.id}`, { role: 'web_editor' })
  assert.equal((await viewer.send('GET', shared)).status, 401)
  await admin.send('PATCH', `/api/users/${editor.id}`, { role: 'commentator' })
  assert.equal(await accessOf(editor), 'comment')
})

test('an editor can share with another editor, who only views and comments on that project', async () => {
  const { admin, editor } = await cast()
  const guest = await api.account('web_editor', 'guest@visor.test')
  const access = '/api/projects/shared/access'
  assert.equal((await guest.send('GET', '/api/projects/shared')).status, 404)
  assert.equal((await editor.send('POST', access, { email: guest.email, access: 'view' })).status, 200)
  const { body: project } = await guest.send('GET', '/api/projects/shared')
  assert.deepEqual([project.access, project.canManage], ['comment', false])
  assert.equal((await guest.send('PATCH', '/api/projects/shared', { name: 'Change' })).status, 403)
  assert.equal((await guest.send('DELETE', '/api/projects/shared')).status, 403)
  assert.equal((await guest.send('POST', access, { email: 'outsider@visor.test', access: 'view' })).status, 403)
  assert.equal((await guest.send('POST', '/api/projects', { name: 'Mine', bounds: [-88, 15, -87, 16] })).body.access, 'edit')

  // Sharing for viewing does not remove edit access, from oneself or from another editor.
  assert.equal((await editor.send('POST', access, { email: editor.email, access: 'view' })).status, 409)
  await admin.send('POST', access, { email: guest.email, access: 'edit' })
  assert.equal((await editor.send('POST', access, { email: guest.email, access: 'view' })).status, 409)
  assert.equal((await guest.send('GET', '/api/projects/shared')).body.access, 'edit')
})

test('registration activates a WebEditor who must set up two-step verification', async () => {
  const admin = await api.account('admin', 'admin@visor.test')
  const send = api.client()
  const person = { name: 'Marta', email: 'Marta@visor.test', password: 'a long phrase of my own', role: 'admin', active: true }
  const reply = await send('POST', '/api/auth/register', person)
  assert.deepEqual([reply.status, reply.headers.getSetCookie()], [202, []])

  assert.equal((await send('POST', '/api/auth/login', { ...person, password: 'another different phrase' })).status, 401)
  const signedIn = await send('POST', '/api/auth/login', person)
  const { user } = signedIn.body
  assert.deepEqual([signedIn.status, user.role, user.pending], [200, 'web_editor', 'setup'])
  const accounts: { id: string; email: string; role: string; active: boolean; requested: boolean }[] =
    (await admin.send('GET', '/api/users')).body
  const account = accounts.find(({ id }) => id === user.id)!
  assert.deepEqual([account.email, account.role, account.active, account.requested], ['marta@visor.test', 'web_editor', true, false])
  assert.equal((await send('GET', '/api/projects')).status, 403)
  assert.equal((await admin.send('DELETE', `/api/users/${account.id}`)).status, 404)
})

test('the signup migration activates old requests without reactivating disabled accounts', async () => {
  const saved = await passwordHash(password)
  await pool.query(
    `INSERT INTO users (email, name, password_hash, role, active, requested)
     VALUES ('waiting@visor.test', 'Waiting', $1, 'web_editor', false, true),
            ('disabled@visor.test', 'Disabled', $1, 'web_editor', false, false)`,
    [saved],
  )
  await pool.query("DELETE FROM schema_migrations WHERE name = '011-open-registration.sql'")
  await migrate(pool)
  const { rows } = await pool.query('SELECT email, role, active, requested FROM users ORDER BY email')
  assert.deepEqual(rows, [
    { email: 'disabled@visor.test', role: 'web_editor', active: false, requested: false },
    { email: 'waiting@visor.test', role: 'web_editor', active: true, requested: false },
  ])

  await pool.query(
    `INSERT INTO users (email, name, password_hash, role, active, requested)
     VALUES ('late@visor.test', 'Late signup', $1, 'web_editor', false, true)`,
    [saved],
  )
  const send = api.client()
  assert.equal((await send('POST', '/api/auth/login', { email: 'late@visor.test', password: 'an incorrect passphrase' })).status, 401)
  const reply = await send('POST', '/api/auth/login', { email: 'late@visor.test', password })
  assert.deepEqual([reply.status, reply.body.user.role, reply.body.user.pending], [200, 'web_editor', 'setup'])
  const { rows: [late] } = await pool.query("SELECT active, requested FROM users WHERE email = 'late@visor.test'")
  assert.deepEqual(late, { active: true, requested: false })
})

test('registering does not reveal or change an existing account', async () => {
  const viewer = await api.account('viewer', 'viewer@visor.test')
  const reply = await api.client()('POST', '/api/auth/register', { name: 'Someone', email: viewer.email, password: 'a long phrase of my own' })
  assert.equal(reply.status, 202)
  assert.equal((await viewer.send('GET', '/api/auth/session')).body.user.name, viewer.email)
  assert.equal((await api.client()('POST', '/api/auth/login', { email: viewer.email, password })).status, 200)
  assert.equal((await pool.query('SELECT 1 FROM users')).rowCount, 1)
})

test('registrations are validated and rate-limited', async () => {
  const send = api.client()
  const register = (email: string, extra = {}) =>
    send('POST', '/api/auth/register', { name: 'Person', email, password: 'a long phrase of my own', ...extra })
  assert.equal((await register('mal')).status, 422)
  assert.equal((await register('a@visor.test', { password: 'short' })).status, 422)
  assert.equal((await register('a@visor.test', { name: ' ' })).status, 422)
  for (let count = 1; count <= 5; count++) assert.equal((await register(`p${count}@visor.test`)).status, 202)
  assert.equal((await register('p6@visor.test')).status, 429)
})

test('expired sessions and deactivated accounts lose access at once', async () => {
  const { admin, viewer, outsider } = await cast()
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [outsider.id])
  assert.equal((await outsider.send('GET', '/api/auth/two-factor')).status, 401)
  assert.equal((await admin.send('PATCH', `/api/users/${viewer.id}`, { active: false })).status, 200)
  assert.equal((await viewer.send('GET', '/api/projects/shared/layers/area/geojson')).status, 401)
  assert.equal((await viewer.send('POST', '/api/auth/login', { email: viewer.email, password })).status, 401)
  await admin.send('PATCH', `/api/users/${viewer.id}`, { active: true })
  assert.equal((await viewer.send('GET', '/api/auth/two-factor')).status, 401)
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
  const input = { email: 'New@Visor.test', name: 'New person', role: 'viewer', password }
  const created = await admin.send('POST', '/api/users', input)
  assert.equal(created.status, 201)
  assert.deepEqual(Object.keys(created.body).sort(), ['active', 'email', 'id', 'name', 'requested', 'requireTwoFactor', 'role', 'twoFactor'])
  assert.equal((await admin.send('POST', '/api/users', input)).status, 409)
  for (const bad of [{ email: 'x' }, { name: '' }, { role: 'root' }, { password: 'short' }]) {
    assert.equal((await admin.send('POST', '/api/users', { ...input, email: 'b@visor.test', ...bad })).status, 422)
  }
  const send = api.client()
  assert.equal((await send('POST', '/api/auth/login', { email: input.email, password })).status, 200)
  await admin.send('PATCH', `/api/users/${created.body.id}`, { password: 'other temporary passphrase' })
  assert.equal((await send('GET', '/api/auth/session')).body.user, null)
  assert.equal((await send('POST', '/api/auth/login', { email: input.email, password })).status, 401)
  assert.equal((await send('POST', '/api/auth/login', { email: input.email, password: 'other temporary passphrase' })).status, 200)
})

test('the Admin overview counts maps and never returns temporary passwords', async () => {
  const { admin } = await cast()
  await pool.query("UPDATE projects SET public = true WHERE slug = 'shared'")
  const input = { email: 'invited@visor.test', role: 'viewer', requireTwoFactor: true }
  const created = await admin.send('POST', '/api/users', input)
  assert.equal(created.status, 201)
  assert.equal(created.headers.get('cache-control'), 'no-store')
  assert.equal(created.body.name, 'invited')
  assert.match(created.body.temporaryPassword, /^[A-Za-z0-9_-]{32}$/)
  assert.equal((await admin.send('POST', '/api/users', input)).status, 409)

  const { status, body } = await admin.send('GET', '/api/users/overview')
  assert.equal(status, 200)
  assert.equal(body.projects, 2)
  assert.equal(body.publicProjects, 1)
  assert.equal(body.layers, 2)
  assert.equal(body.accounts.length, 5)
  const account = body.accounts.find(({ id }: { id: string }) => id === created.body.id)
  const { temporaryPassword, ...publicFields } = created.body
  assert.deepEqual(account, publicFields)
  assert.equal(JSON.stringify(body).includes(temporaryPassword), false)
})

test('generated passwords allow one sign-in and can be reissued', async () => {
  const { admin } = await cast()
  const email = 'invited@visor.test'
  const { body: created } = await admin.send('POST', '/api/users', { email, role: 'viewer' })
  const first = api.client()
  const second = api.client()
  const signIns = await Promise.all([first, second].map((send) =>
    send('POST', '/api/auth/login', { email, password: created.temporaryPassword })))
  assert.deepEqual(signIns.map(({ status }) => status).sort(), [200, 401])
  const winner = signIns[0].status === 200 ? first : second
  assert.equal((await winner('GET', '/api/auth/session')).body.user.pending, 'password')
  assert.equal((await winner('GET', '/api/users/overview')).status, 403)

  const reset = await admin.send('PATCH', `/api/users/${created.id}`, { generatePassword: true })
  assert.equal(reset.status, 200)
  assert.notEqual(reset.body.temporaryPassword, created.temporaryPassword)
  assert.equal((await winner('GET', '/api/auth/session')).body.user, null)
  assert.equal((await first('POST', '/api/auth/login', { email, password: created.temporaryPassword })).status, 401)
  const current = reset.body.temporaryPassword
  const next = 'personal test passphrase'
  assert.equal((await first('POST', '/api/auth/login', { email, password: current })).status, 200)
  assert.equal((await first('POST', '/api/auth/password', { current, password: next })).status, 204)
  assert.equal((await second('POST', '/api/auth/login', { email, password: current })).status, 401)
  assert.equal((await second('POST', '/api/auth/login', { email, password: next })).body.user.pending, null)
})

test('people change their own name, and only theirs', async () => {
  const { admin, viewer } = await cast()
  const change = (name: unknown) => viewer.send('POST', '/api/auth/name', { name, id: admin.id })
  assert.equal((await change('  Ana Mejía ')).status, 204)
  for (const name of ['', '   ', 'a\nb', 'a'.repeat(121), 5]) assert.equal((await change(name)).status, 422, String(name))
  assert.equal((await viewer.send('GET', '/api/auth/session')).body.user.name, 'Ana Mejía')
  const names = new Map((await admin.send('GET', '/api/users')).body.map(({ id, name }: { id: string; name: string }) => [id, name]))
  assert.deepEqual([names.get(viewer.id), names.get(admin.id)], ['Ana Mejía', admin.email])
  assert.equal((await api.client()('POST', '/api/auth/name', { name: 'Ana' })).status, 401)
})

test('changing your own password closes your other sessions', async () => {
  const { viewer } = await cast()
  const other = api.client()
  await other('POST', '/api/auth/login', { email: viewer.email, password })
  const change = (current: string, next: string) => viewer.send('POST', '/api/auth/password', { current, password: next })
  assert.equal((await change('completely wrong one', 'new long passphrase')).status, 422)
  assert.equal((await change(password, 'short')).status, 422)
  assert.equal((await change(password, 'new long passphrase')).status, 204)
  assert.equal((await viewer.send('GET', '/api/projects')).status, 200)
  assert.equal((await other('GET', '/api/auth/two-factor')).status, 401)
  assert.equal((await api.client()('POST', '/api/auth/password', { current: password, password })).status, 401)
})

test('login, session and logout', async () => {
  const { viewer } = await cast()
  const send = api.client()
  assert.deepEqual((await send('GET', '/api/auth/session')).body, { user: null })
  const reply = await send('POST', '/api/auth/login', { email: ' VIEWER@visor.test ', password })
  assert.match(reply.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/)
  assert.deepEqual((await send('GET', '/api/auth/session')).body.user, { id: viewer.id, name: viewer.email, role: 'viewer', pending: null })
  const { rows } = await pool.query('SELECT token_hash FROM sessions')
  const token = reply.headers.get('set-cookie')!.match(/=([^;]+)/)![1]
  assert.ok(rows.every(({ token_hash }) => token_hash !== token))
  assert.equal((await send('POST', '/api/auth/logout')).status, 204)
  assert.equal((await send('GET', '/api/auth/two-factor')).status, 401)
})

test('repeated failed logins are throttled', async () => {
  await cast()
  const send = api.client()
  const statuses = []
  for (let i = 0; i < 9; i++) {
    statuses.push((await send('POST', '/api/auth/login', { email: 'viewer@visor.test', password: 'completely wrong one' })).status)
  }
  assert.deepEqual(statuses, [...Array(8).fill(401), 429])
  assert.equal((await send('POST', '/api/auth/login', { email: 'viewer@visor.test', password })).status, 429)
})

test('writes from another origin are refused', async () => {
  const { admin } = await cast()
  for (const foreign of ['http://evil.test', 'null', '']) {
    assert.equal((await admin.send('PATCH', '/api/projects/shared', { name: 'X' }, { origin: foreign })).status, 403)
  }
  assert.equal((await admin.send('PATCH', '/api/projects/shared', { name: 'X' }, { origin })).status, 200)
})

test('responses are not reused after access is withdrawn', async () => {
  const { viewer, editor } = await cast()
  assert.equal((await viewer.send('GET', '/api/projects/shared')).headers.get('cache-control'), 'no-store')
  const path = '/api/projects/shared/layers/area/geojson'
  const layer = await viewer.send('GET', path)
  assert.match(layer.headers.get('content-type')!, /^application\/geo\+json/)
  assert.equal(layer.headers.get('cache-control'), 'private, no-cache')
  const etag = layer.headers.get('etag')!
  // fetch adds "Cache-Control: no-cache" to conditional requests, which disables 304 in Express.
  const conditional = { 'if-none-match': etag, 'cache-control': 'max-age=0' }
  assert.equal((await viewer.send('GET', path, undefined, conditional)).status, 304)
  await editor.send('DELETE', `/api/projects/shared/access/${viewer.id}`)
  assert.equal((await viewer.send('GET', path, undefined, conditional)).status, 404)
})

test('malformed bodies give a client error', async () => {
  const { admin } = await cast()
  assert.equal((await admin.send('POST', '/api/projects', [])).status, 400)
  assert.equal((await admin.send('PATCH', '/api/users/not-a-uuid', { active: true })).status, 400)
  assert.equal((await admin.send('GET', '/api/nothing')).status, 404)
})

test('the first Admin is created once', async () => {
  const input = { email: 'First@visor.test', password, name: undefined }
  assert.equal(await createAdmin(pool, input), true)
  assert.equal(await createAdmin(pool, { ...input, email: 'second@visor.test' }), false)
  assert.equal((await api.client()('POST', '/api/auth/login', { email: 'first@visor.test', password })).status, 200)
  await pool.query('TRUNCATE users CASCADE')
  await assert.rejects(createAdmin(pool, { ...input, password: 'short' }))
})

test('a temporary password only allows changing it', async () => {
  const { admin, viewer } = await cast()
  const temporary = 'long temporary passphrase'
  const { body: created } = await admin.send('POST', '/api/users', { email: 'new@visor.test', name: 'New person', role: 'viewer', password: temporary })
  const send = api.client()
  const { body: { user } } = await send('POST', '/api/auth/login', { email: 'new@visor.test', password: temporary })
  assert.equal(user.pending, 'password')
  for (const path of ['/api/projects', '/api/projects/shared', '/api/projects/shared/layers/area/geojson', '/api/users']) {
    assert.equal((await send('GET', path)).status, 403, path)
  }
  assert.equal((await send('PATCH', `/api/users/${viewer.id}`, { active: false })).status, 403)
  assert.equal((await send('POST', '/api/auth/name', { name: 'Ana' })).status, 403)
  const change = (next: string) => send('POST', '/api/auth/password', { current: temporary, password: next })
  assert.equal((await change(temporary)).status, 422)
  assert.equal((await change('a long passphrase of mine')).status, 204)
  assert.equal((await send('GET', '/api/projects')).status, 200)
  assert.equal((await send('GET', '/api/auth/session')).body.user.pending, null)
  // Resetting it makes it temporary. Resetting your own does not.
  await admin.send('PATCH', `/api/users/${created.id}`, { password: temporary })
  assert.equal((await send('POST', '/api/auth/login', { email: 'new@visor.test', password: temporary })).body.user.pending, 'password')
  await admin.send('PATCH', `/api/users/${admin.id}`, { password: 'another admin passphrase' })
  assert.equal((await api.signIn(send, admin.email, 'another admin passphrase')).body.user.pending, null)
})

test('predictable passwords are refused', async () => {
  const { admin } = await cast()
  const create = async (value: string) => (await admin.send('POST', '/api/users', {
    email: 'marta.lopez@visor.test', name: 'Marta López', role: 'viewer', password: value,
  })).status
  for (const bad of ['password1234', 'Contraseña2026!', '123456789012', 'aaaaaaaaaaaaaa', 'MartaLopez2026', 'marta.lopez@visor.test', 'Flyght7-2026-2026']) {
    assert.equal(await create(bad), 422, bad)
  }
  assert.equal(await create('green map by the river'), 201)
})

test('behind the proxy, failed logins elsewhere do not lock the owner out', async () => {
  const { viewer } = await cast()
  const proxied = await startApi(pool, { behindProxy: true })
  try {
    const attempt = async (address: string, value: string) => (await proxied.client()(
      'POST', '/api/auth/login', { email: viewer.email, password: value }, { 'x-forwarded-for': address },
    )).status
    for (let i = 0; i < 8; i++) assert.equal(await attempt('203.0.113.9', 'completely wrong one'), 401)
    assert.equal(await attempt('203.0.113.9', password), 429)
    // The part written by the caller does not count: only the one added by the proxy.
    assert.equal(await attempt('198.51.100.1, 203.0.113.9', password), 429)
    assert.equal(await attempt('198.51.100.1', password), 200)
    await pool.query('UPDATE login_limits SET attempts = 100')
    assert.equal(await attempt('198.51.100.2', password), 429)
  } finally {
    await proxied.close()
  }
})

test('addresses are grouped by network in IPv6', () => {
  assert.equal(addressKey('2001:db8:1:2::5'), addressKey('2001:0db8:1:2:ffff::1'))
  assert.notEqual(addressKey('2001:db8:1:2::5'), addressKey('2001:db8:1:3::5'))
  assert.equal(addressKey('::ffff:203.0.113.9'), '203.0.113.9')
  assert.equal(addressKey('::1'), '0:0:0:0')
})

test('responses carry security headers', async () => {
  const secure = await startApi(pool, { secureCookies: true })
  try {
    for (const path of ['/api/health', '/api/projects']) {
      const { headers } = await secure.client()('GET', path)
      assert.match(headers.get('content-security-policy')!, /frame-ancestors 'none'/)
      assert.equal(headers.get('x-content-type-options'), 'nosniff')
      assert.equal(headers.get('strict-transport-security'), 'max-age=31536000')
    }
    const { email } = await api.account('viewer', 'secure@visor.test')
    const reply = await secure.client()('POST', '/api/auth/login', { email, password })
    assert.match(reply.headers.get('set-cookie')!, /^__Host-viewer_session=.*; HttpOnly; Secure; SameSite=Lax/)
  } finally {
    await secure.close()
  }
  assert.equal((await api.client()('GET', '/api/health')).headers.get('strict-transport-security'), null)
})

test('the published viewer refuses an unsafe configuration', async () => {
  const VIEWER_SECRET_KEY = secretKey.toString('base64')
  assert.deepEqual(readConfig({ VIEWER_SECRET_KEY, VIEWER_ORIGIN: 'https://visor.example.com/' }), {
    origins: ['https://visor.example.com'], secureCookies: true, behindProxy: true, secretKey, cesiumToken: '',
  })
  assert.equal(readConfig({ VIEWER_SECRET_KEY, VIEWER_CESIUM_TOKEN: ' a.b.c\n' }).cesiumToken, 'a.b.c')
  assert.equal(readConfig({ VIEWER_SECRET_KEY }).secureCookies, false)
  assert.equal(readConfig({ VIEWER_SECRET_KEY, VIEWER_ORIGIN: 'http://127.0.0.1:4175' }).behindProxy, false)
  assert.throws(() => readConfig({ VIEWER_SECRET_KEY, VIEWER_ORIGIN: 'http://visor.example.com' }), /https/)
  assert.throws(() => readConfig({ VIEWER_SECRET_KEY, NODE_ENV: 'production' }), /VIEWER_ORIGIN/)
  assert.throws(() => readConfig({}), /VIEWER_SECRET_KEY/)
  assert.throws(() => readConfig({ VIEWER_SECRET_KEY: 'short' }), /VIEWER_SECRET_KEY/)
  const as = (rolsuper: boolean) => ({ query: async () => ({ rows: [{ rolsuper }] }) }) as unknown as pg.Pool
  await assert.rejects(refuseSuperuser(as(true)), /superuser/)
  await refuseSuperuser(as(false))
})

test('only Admin or the editor who created a project can delete it', async () => {
  const { admin, editor, viewer, outsider, anonymous } = await cast()
  const remove = async ({ send }: { send: typeof admin.send }, slug: string) => (await send('DELETE', `/api/projects/${slug}`)).status
  assert.equal(await remove(anonymous, 'shared'), 401)
  assert.equal(await remove(outsider, 'shared'), 404)
  assert.equal(await remove(viewer, 'shared'), 403)
  assert.equal(await remove(editor, 'shared'), 403)
  assert.equal(await remove(editor, 'other'), 404)
  const { body: own } = await editor.send('POST', '/api/projects', { name: 'Mine', bounds: [-88, 15, -87, 16] })
  assert.equal(own.canManage, true)
  // Without access, having created it is not enough.
  await pool.query('DELETE FROM project_access WHERE project_slug = $1', [own.slug])
  assert.equal(await remove(editor, own.slug), 404)
  await grant(pool, own.slug, editor.id, 'edit')
  assert.equal(await remove(editor, own.slug), 204)
  assert.equal(await remove(admin, 'shared'), 204)
  assert.deepEqual((await admin.send('GET', '/api/projects')).body.map(({ slug }: { slug: string }) => slug), ['other'])
})

test('the Cesium token reaches people without an account, and may be missing', async () => {
  assert.deepEqual((await api.client()('GET', '/api/config')).body, { cesiumToken: '' })
  const other = await startApi(pool, { cesiumToken: 'a.b.c' })
  try {
    const { status, headers, body } = await other.client()('GET', '/api/config')
    assert.deepEqual([status, headers.get('cache-control'), body], [200, 'no-store', { cesiumToken: 'a.b.c' }])
  } finally {
    await other.close()
  }
})
