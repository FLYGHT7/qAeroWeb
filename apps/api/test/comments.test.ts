import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { maximumComments, maximumSketchPoints } from '../../../shared/viewer.ts'
import { addProject, freshDatabase, grant, startApi } from './support.ts'

let pool: pg.Pool
let api: Awaited<ReturnType<typeof startApi>>
const path = '/api/projects/shared/comments'
const geometry = { type: 'Point', coordinates: [-87.5, 15.25] }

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
  const editor = await api.account('web_editor', 'editor@visor.test')
  const ana = await api.account('commentator', 'ana@visor.test')
  const beto = await api.account('commentator', 'beto@visor.test')
  const viewer = await api.account('viewer', 'viewer@visor.test')
  await grant(pool, 'shared', editor.id, 'edit')
  for (const { id } of [ana, beto, viewer]) await grant(pool, 'shared', id, 'view')
  return { editor, ana, beto, viewer }
}

test('comments are written at a place and read by whoever can comment', async () => {
  const { editor, ana, beto, viewer } = await cast()
  const first = await ana.send('POST', path, { geometry: { ...geometry, extra: 1 }, text: '  Check this\r\nobstacle ' })
  assert.equal(first.status, 201)
  const { id, createdAt, ...rest } = first.body
  assert.deepEqual(rest, { author: { id: ana.id, name: ana.email }, text: 'Check this\nobstacle', geometry, editedAt: null })
  assert.ok(Date.now() - Date.parse(createdAt) < 60_000)
  const second = await editor.send('POST', path, { geometry, text: 'Done' })
  assert.deepEqual((await beto.send('GET', path)).body, [first.body, second.body])

  // Being public does not show them.
  await pool.query("UPDATE projects SET public = true WHERE slug = 'shared'")
  const stranger = await api.account('commentator', 'stranger@visor.test')
  assert.equal((await api.client()('GET', path)).status, 401)
  for (const { send } of [viewer, stranger]) {
    assert.equal((await send('GET', path)).status, 403)
    assert.equal((await send('POST', path, { geometry, text: 'Hello' })).status, 403)
  }
  assert.equal(JSON.stringify((await api.client()('GET', '/api/projects/shared')).body).includes('obstacle'), false)
})

test('each person changes their own comments, and editors also delete the others', async () => {
  const { editor, ana, beto } = await cast()
  const { body: { id } } = await ana.send('POST', path, { geometry, text: 'First' })
  const changed = await ana.send('PATCH', `${path}/${id}`, { text: 'Second' })
  assert.deepEqual([changed.status, changed.body.text, typeof changed.body.editedAt], [200, 'Second', 'string'])
  for (const { send } of [beto, editor]) assert.equal((await send('PATCH', `${path}/${id}`, { text: 'Mine' })).status, 403)
  assert.equal((await beto.send('DELETE', `${path}/${id}`)).status, 403)
  // It cannot be reached through another project.
  await grant(pool, 'other', ana.id, 'view')
  assert.equal((await ana.send('DELETE', `/api/projects/other/comments/${id}`)).status, 404)
  assert.equal((await editor.send('DELETE', `${path}/${id}`)).status, 204)
  assert.equal((await ana.send('PATCH', `${path}/${id}`, { text: 'Third' })).status, 404)

  // Without access, not even their own.
  const { body: own } = await beto.send('POST', path, { geometry, text: 'Mine' })
  await editor.send('DELETE', `/api/projects/shared/access/${beto.id}`)
  assert.equal((await beto.send('DELETE', `${path}/${own.id}`)).status, 404)
  assert.deepEqual((await ana.send('GET', path)).body.map(({ text }: { text: string }) => text), ['Mine'])
})

test('comments without text, too long, out of the world or too many are refused', async () => {
  const { ana } = await cast()
  for (const text of [undefined, 5, '', ' \n ', 'x'.repeat(2001), 'a\0b', '\ud800']) {
    assert.equal((await ana.send('POST', path, { geometry, text })).status, 422, JSON.stringify(text))
  }
  for (const coordinates of [undefined, [], [-87.5], [-181, 15], [-87, 91], ['-87', 15], [null, 15], [-87, 15, 0]]) {
    assert.equal((await ana.send('POST', path, { geometry: { type: 'Point', coordinates }, text: 'x' })).status, 422, JSON.stringify(coordinates))
  }
  assert.equal((await ana.send('POST', path, { geometry: { type: 'Polygon', coordinates: [] }, text: 'x' })).status, 422)
  await pool.query(
    "INSERT INTO comments (project_slug, user_id, text, geometry) SELECT 'shared', $1, 'x', $2 FROM generate_series(1, $3)",
    [ana.id, geometry, maximumComments],
  )
  assert.equal((await ana.send('POST', path, { geometry, text: 'One more' })).status, 422)
  assert.equal((await ana.send('GET', path)).body.length, maximumComments)
})

test('a sketch is a comment whose text is optional', async () => {
  const { ana } = await cast()
  const line = (points: number) => Array.from({ length: points }, (_, index) => [-179.123456 + index / 1e6, -89.123456])
  const sketch = (coordinates: unknown) => ({ geometry: { type: 'MultiLineString', coordinates }, text: '' })
  const saved = await ana.send('POST', path, sketch([line(2), line(3)]))
  assert.deepEqual([saved.status, saved.body.text, saved.body.geometry.coordinates], [201, '', [line(2), line(3)]])
  assert.equal((await ana.send('PATCH', `${path}/${saved.body.id}`, { text: 'Runway' })).body.text, 'Runway')
  assert.equal((await ana.send('PATCH', `${path}/${saved.body.id}`, { text: ' ' })).body.text, '')
  // The largest one fits in a request, with the longest text.
  const largest = { ...sketch([line(maximumSketchPoints / 2), line(maximumSketchPoints / 2)]), text: '水'.repeat(2000) }
  assert.equal((await ana.send('POST', path, largest)).status, 201)
  for (const strokes of [undefined, [], [[]], [line(1)], [line(2), 5], [line(maximumSketchPoints), line(2)], [[[0, 0], [0, 91]]]]) {
    assert.equal((await ana.send('POST', path, sketch(strokes))).status, 422, JSON.stringify(strokes)?.slice(0, 60))
  }
})
