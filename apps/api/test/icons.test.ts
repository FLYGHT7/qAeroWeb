import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { maximumIconBytes, maximumIcons } from '../../../shared/viewer.ts'
import { addProject, freshDatabase, grant, startApi } from './support.ts'
import type { Client } from './support.ts'

let pool: pg.Pool
let api: Awaited<ReturnType<typeof startApi>>
let send: Client
let viewer: Client
let ids: { editor: string; viewer: string }

before(async () => {
  pool = await freshDatabase()
  api = await startApi(pool)
  const [editor, reader] = [await api.account('web_editor', 'editor@visor.test'), await api.account('viewer', 'viewer@visor.test')]
  send = editor.send
  viewer = reader.send
  ids = { editor: editor.id, viewer: reader.id }
})
beforeEach(async () => {
  await pool.query('TRUNCATE projects CASCADE')
  for (const slug of ['map', 'second']) {
    await addProject(pool, slug)
    await grant(pool, slug, ids.editor, 'edit')
  }
  await grant(pool, 'map', ids.viewer, 'view')
})
after(async () => {
  await api?.close()
  await pool?.end()
})

const path = '/api/projects/map'
const svg = (content = '<circle r="4"/>', attributes = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 32 32" ${attributes}>${content}</svg>`
// The web app sends the icons as bytes: together they exceed the limit for JSON.
const upload = (...icons: object[]) => send('POST', `${path}/icons`, Buffer.from(JSON.stringify({ icons })))
const style = { color: '#ff8800', fillOpacity: 0.5, outline: 'none' }

test('icons are uploaded together, read by whoever sees the project, and used by a layer', async () => {
  const military = svg('<circle r="9" style="fill:none;stroke:param(fill)#000080"/>')
  const added = await upload({ name: 'VOR', svg: svg() }, { name: ' Military ', svg: military })
  assert.equal(added.status, 201, JSON.stringify(added.body))
  assert.deepEqual(added.body.icons.map(({ name }: any) => name), ['Military', 'VOR'])

  const [{ id }] = added.body.icons
  assert.deepEqual((await viewer('GET', `${path}/icons/${id}`)).body, { svg: military })
  assert.deepEqual((await viewer('GET', path)).body.icons, added.body.icons)
  assert.deepEqual((await send('GET', `${path}/icons`)).body.map(({ svg }: any) => svg), [military, svg()])
  assert.equal((await api.client()('GET', `${path}/icons/${id}`)).status, 401)
  await pool.query("UPDATE projects SET public = true WHERE slug = 'map'")
  assert.equal((await api.client()('GET', `${path}/icons/${id}`)).status, 200)
  assert.equal((await api.client()('GET', `${path}/icons`)).status, 401)

  const chosen = { ...style, icon: `svg:${id}`, iconOutline: '#ABCDEF' }
  const changed = await send('PATCH', `${path}/layers/area`, { style: chosen })
  assert.deepEqual(changed.body.layers[0].style, { ...chosen, iconOutline: '#abcdef' })
})

test('an icon in use is not deleted, and a layer cannot use one from another project', async () => {
  const [{ id }] = (await upload({ name: 'VOR', svg: svg() })).body.icons
  const icon = `svg:${id}`
  assert.equal((await send('PATCH', '/api/projects/second/layers/area', { style: { ...style, icon } })).status, 422)
  assert.equal((await send('GET', `/api/projects/second/icons/${id}`)).status, 404)
  assert.equal((await send('DELETE', `/api/projects/second/icons/${id}`)).status, 404)

  assert.equal((await send('PATCH', `${path}/layers/area`, { style: { ...style, icon } })).status, 200)
  const refused = await send('DELETE', `${path}/icons/${id}`)
  assert.deepEqual([refused.status, refused.body.error], [409, 'The layer Área uses this icon. Choose another one for it first.'])

  // The icon of a single value counts too.
  const by = { field: 'type', colors: [{ value: 'A', color: '#ffffff', icon }, { value: 'B', color: '#ffffff', icon: 'vor' }, { value: 'C', color: '#ffffff', icon }] }
  assert.equal((await send('PATCH', '/api/projects/second/layers/area', { style: { ...style, by } })).status, 422)
  const saved = await send('PATCH', `${path}/layers/area`, { style: { ...style, iconOutline: '#abcdef', by } })
  assert.deepEqual(saved.body.layers[0].style, { ...style, iconOutline: '#abcdef', by })
  assert.equal((await send('DELETE', `${path}/icons/${id}`)).status, 409)

  assert.equal((await send('PATCH', `${path}/layers/area`, { style })).status, 200)
  assert.deepEqual((await send('DELETE', `${path}/icons/${id}`)).body.icons, [])
  assert.equal((await send('PATCH', `${path}/layers/area`, { style: { ...style, icon } })).status, 422)
  for (const wrong of ['svg:', 'svg:1', `svg:${id}'`, `SVG:${id}`]) {
    assert.equal((await send('PATCH', `${path}/layers/area`, { style: { ...style, icon: wrong } })).status, 422, wrong)
  }
})

test('the files of common editors are accepted', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgo='
  for (const accepted of [
    `\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- Created with Inkscape -->\n<!-- a > b -->\n${svg()}`,
    `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${svg()}`,
    '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><svg:path d="M0 0"/></svg:svg>',
    svg(`<image xlink:href="${png}"/><image href='${png}'/>`),
    svg('<defs><linearGradient id="a"/></defs><use xlink:href="#a"/><use href = "#a"/><path fill="url(#a)" style="fill:url(&quot;#a&quot;);marker:url( \'#a\' )"/>'),
    svg('<metadata><rdf:RDF xmlns:rdf="r"><x rdf:resource="http://purl.org/dc/dcmitype/StillImage"/></rdf:RDF></metadata><text>on and on</text>'),
  ]) {
    const reply = await upload({ name: 'Icon', svg: accepted })
    assert.equal(reply.status, 201, `${JSON.stringify(reply.body)} ${accepted}`)
  }
})

test('unsafe or wrong files are refused and nothing is saved', async () => {
  for (const [bad, reason] of [
    ['', /not an SVG/], ['<html><svg/></html>', /not an SVG/], ['hello', /not an SVG/], [7, /not an SVG/], [svg('\0'), /not an SVG/],
    [svg('<script>alert(1)</script>'), /scripts/], [svg('<SCRIPT/>'), /scripts/], [svg('<svg:script/>'), /scripts/],
    [svg('', 'onload="alert(1)"'), /scripts/], [svg('<a\nonclick = "x"/>'), /scripts/], [svg('<path d=""onclick="x"/>'), /scripts/],
    [svg('<foreignObject><p/></foreignObject>'), /scripts/], [svg('<a xlink:href="javascript:alert(1)"/>'), /scripts/],
    [svg('<a href="&#106;avascript:alert(1)"/>'), /scripts/], [svg('<image href="https://example.com/a.png"/>'), /scripts/],
    [svg('<image href="data:image/svg+xml;base64,PHN2Zz4="/>'), /scripts/], [svg('<use href="other.svg#a"/>'), /scripts/],
    [svg('<path style="fill:url(https://example.com/a)"/>'), /scripts/], [svg('<style>@import "a.css";</style>'), /scripts/],
    [`<!DOCTYPE svg [<!ENTITY a "aaaa">]>${svg('&a;')}`, /entities/],
    [`${'<!---->'.repeat(18_000)}x`, /not an SVG/], [svg(' '.repeat(maximumIconBytes)), /larger than 128 KB/],
  ] as [unknown, RegExp][]) {
    const reply = await upload({ name: 'Good', svg: svg() }, { name: 'Bad', svg: bad })
    assert.equal(reply.status, 422, String(bad).slice(0, 200))
    assert.match(reply.body.error, reason, String(bad).slice(0, 200))
  }
  assert.equal((await upload({ name: '', svg: svg() })).status, 422)
  assert.equal((await send('POST', `${path}/icons`, Buffer.from('{'))).status, 400)
  assert.equal((await send('POST', `${path}/icons`)).status, 400)
  assert.equal((await pool.query('SELECT 1 FROM icons')).rowCount, 0)
})

test('a project has a maximum of icons, even with simultaneous uploads, and they are deleted with it', async () => {
  const many = Array.from({ length: maximumIcons - 1 }, (_, index) => ({ name: `Icon ${index}`, svg: svg() }))
  assert.equal((await upload(...many)).status, 201)
  const replies = await Promise.all([upload({ name: 'a', svg: svg() }), upload({ name: 'b', svg: svg() })])
  assert.deepEqual(replies.map(({ status }) => status).sort(), [201, 422])
  await pool.query("DELETE FROM projects WHERE slug = 'map'")
  assert.equal((await pool.query('SELECT 1 FROM icons')).rowCount, 0)
})
