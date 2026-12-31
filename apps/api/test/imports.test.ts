import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import type pg from 'pg'
import { migrate } from '../src/migrations.ts'
import { emptyRecycleBin } from '../src/recycle-bin.ts'
import { spanish } from '../src/spanish.ts'
import { addProject, freshDatabase, grant, startApi } from './support.ts'
import type { Client } from './support.ts'

let pool: pg.Pool
let api: Awaited<ReturnType<typeof startApi>>
let send: Client
let folder: string

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'viewer-test-'))
  pool = await freshDatabase()
  api = await startApi(pool)
  send = (await api.account('web_editor', 'editor@visor.test')).send
})
beforeEach(async () => {
  await pool.query('TRUNCATE projects CASCADE')
  await addProject(pool, 'map')
  await pool.query("INSERT INTO project_access SELECT 'map', id, 'edit' FROM users WHERE email = 'editor@visor.test'")
})
after(async () => {
  await api?.close()
  await pool?.end()
  rmSync(folder, { recursive: true, force: true })
})

const sample = (name: string) => readFileSync(new URL(`../../../samples/${name}`, import.meta.url))
const upload = (name: string, body: Buffer | object | string, epsg?: number) => send(
  'POST', `/api/projects/map/imports?name=${encodeURIComponent(name)}${epsg ? `&epsg=${epsg}` : ''}`,
  Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
)
const geojson = async (id: string) => (await send('GET', `/api/projects/map/layers/${id}/geojson`)).body
const point = (coordinates: unknown, properties: object = {}) =>
  ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } })
const collection = (...features: object[]) => ({ type: 'FeatureCollection', features })

/** Rewrites the sample ZIP with Python, which the server uses too. */
function zip(code: string): Buffer {
  const path = join(folder, 'case.zip')
  execFileSync('python3', ['-I', '-c', `
import sys, zipfile
source = zipfile.ZipFile(sys.argv[1])
files = {name: source.read(name) for name in source.namelist()}
out = zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED)
${code}
out.close()
`, new URL('../../../samples/demo-epsg32616.zip', import.meta.url).pathname, path])
  return readFileSync(path)
}
const without = (...names: string[]) =>
  zip(`for name, data in files.items():\n  if name not in ${JSON.stringify(names)}: out.writestr(name, data)`)

test('the projected Shapefile matches the GeoJSON sample and keeps its attributes', async () => {
  const fromGeojson = await upload('demo.geojson', sample('demo.geojson'))
  assert.equal(fromGeojson.status, 201, JSON.stringify(fromGeojson.body))
  assert.deepEqual(fromGeojson.body.layers.map(({ id, features, repaired, skipped }: any) => [id, features, repaired, skipped]), [['demo', 2, 0, 0]])
  const fromShapefile = await upload('sample.zip', sample('demo-epsg32616.zip'))
  assert.equal(fromShapefile.status, 201, JSON.stringify(fromShapefile.body))
  assert.equal(fromShapefile.body.crs, 'EPSG:32616')
  assert.equal(fromShapefile.body.layers[0].id, 'demo-2')

  const [polygon, marker] = (await geojson('demo')).features
  const [shape] = (await geojson('demo-2')).features
  assert.deepEqual(shape.properties, { codigo: 'DEMO-01', nombre: 'Área ficticia', radio_km: 3 })
  const corners = (feature: any) => feature.geometry.coordinates[0].map(String).sort()
  assert.deepEqual(corners(shape), corners(polygon))
  assert.deepEqual(marker, { type: 'Feature', properties: { codigo: 'DEMO-02', nombre: 'Punto ficticio' }, geometry: { type: 'Point', coordinates: [-86.295, 15.29, 120] } })
  assert.deepEqual(fromGeojson.body.layers[0].bounds, [-86.32, 15.27, -86.27, 15.31])
})

test('KML keeps heights, attributes, folders and its first color', async () => {
  const reply = await upload('demo.kml', sample('demo.kml'))
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  assert.equal(reply.body.project.layers[0].style.color, '#00a2ff')
  assert.match(reply.body.warnings.join(), /Heights were kept/)
  const [line] = (await geojson('flyght7-sample')).features
  assert.deepEqual(line.geometry.coordinates, [[-86.315, 15.275, 100], [-86.295, 15.29, 120], [-86.275, 15.305, 140]])

  const folders = await upload('carpetas.kml', `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Style id="n"><LineStyle><color>ff0000ff</color></LineStyle></Style>
    <StyleMap id="m"><Pair><key>normal</key><styleUrl>#n</styleUrl></Pair></StyleMap>
    <NetworkLink><Link><href>http://example.com/other.kml</href></Link></NetworkLink>
    <Folder><name>Uno</name><Placemark><name>Año</name><styleUrl>#m</styleUrl>
      <ExtendedData><Data name="tipo"><value>pista</value></Data><SchemaData><SimpleData name="largo">12</SimpleData></SchemaData></ExtendedData>
      <MultiGeometry><Point><coordinates>-87,15</coordinates></Point><Point><coordinates>-88,15</coordinates></Point></MultiGeometry></Placemark></Folder>
    <Folder><name>Dos</name><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>-87,15 -86,15 -86,16 -87,15</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
      <Placemark><name>No place</name></Placemark></Folder></Document></kml>`)
  assert.equal(folders.status, 201, JSON.stringify(folders.body))
  assert.deepEqual(folders.body.layers.map(({ name, features, skipped }: any) => [name, features, skipped]), [['Uno', 1, 0], ['Dos', 1, 1]])
  assert.equal(folders.body.project.layers[0].style.color, '#ff0000')
  assert.match(folders.body.warnings.join(), /NetworkLink/)
  const [feature] = (await geojson('uno')).features
  assert.deepEqual(feature.properties, { name: 'Año', tipo: 'pista', largo: '12' })
  assert.deepEqual(feature.geometry, { type: 'MultiPoint', coordinates: [[-87, 15], [-88, 15]] })
})

/** A KML with a placemark for each geometry. */
const placemarks = (...geometries: string[]) => `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document>${
  geometries.map((geometry) => `<Placemark>${geometry}</Placemark>`).join('')}</Document></kml>`
const kmlPoint = '<Point><coordinates>-87,15,100</coordinates></Point>'
const kmlLine = (coordinates: string) => `<LineString><coordinates>${coordinates}</coordinates></LineString>`
const pointZ = { type: 'Point', coordinates: [-87, 15, 100] }
const lineZ = { type: 'LineString', coordinates: [[-87, 15, 100], [-86, 16, 200]] }

test('a KML placemark keeps its point and its line, together or not', async () => {
  const line = kmlLine('-87,15,100 -86,16,200')
  const reply = await upload('mixed.kml', placemarks(kmlPoint, line, kmlPoint + line, `<MultiGeometry>${kmlPoint}${line}</MultiGeometry>`))
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  const both = { type: 'GeometryCollection', geometries: [pointZ, lineZ] }
  assert.deepEqual((await geojson('mixed')).features.map((feature: any) => feature.geometry), [pointZ, lineZ, both, both])
})

test('KML coordinates can have spaces after the commas', async () => {
  const reply = await upload('spaces.kml', placemarks(
    '<Point><coordinates> -87, 15, 100 </coordinates></Point>', kmlLine('-87, 15, 100\n -86, 16, 200'), kmlLine('-87,15,100,\n-86,16,200,'), kmlLine('-87,x -86,16'),
  ))
  assert.deepEqual([reply.body.layers[0].features, reply.body.layers[0].skipped], [3, 1])
  assert.deepEqual((await geojson('spaces')).features.map((feature: any) => feature.geometry), [pointZ, lineZ, lineZ])
})

test('KML tracks are imported as lines', async () => {
  const track = '<gx:Track><when>2026-01-01T00:00:00Z</when><gx:coord>-87 15 100</gx:coord><gx:coord/><gx:coord>-86 16 200</gx:coord></gx:Track>'
  const reply = await upload('tracks.kml', placemarks(track, `<gx:MultiTrack>${track}${track}</gx:MultiTrack>`))
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  assert.deepEqual((await geojson('tracks')).features.map((feature: any) => feature.geometry),
    [lineZ, { type: 'MultiLineString', coordinates: [lineZ.coordinates, lineZ.coordinates] }])
})

test('vertical lines are kept as lines', async () => {
  const mast = { type: 'LineString', coordinates: [[-87, 15, 0], [-87, 15, 500]] }
  const line = kmlLine('-87,15,0 -87,15,500')
  const reply = await upload('masts.kml', placemarks(line, `<MultiGeometry>${kmlPoint}${line}</MultiGeometry>`, kmlLine('-87,15,0 -87,15,0')))
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  const [layer] = reply.body.layers
  assert.deepEqual([layer.features, layer.repaired, layer.skipped], [2, 0, 1])
  assert.match(reply.body.warnings.join(), /Vertical lines were kept/)
  assert.deepEqual((await geojson('masts')).features.map((feature: any) => feature.geometry), [mast, { type: 'GeometryCollection', geometries: [pointZ, mast] }])
})

test('vertical walls are reported apart from the damaged areas', async () => {
  const area = (coordinates: string) => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coordinates}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
  const floor = area('-87,15,500 -86,15,500 -86,16,500 -87,15,500')
  const wall = area('-87,15,0 -86,15,0 -86,15,500 -87,15,500 -87,15,0')
  const reply = await upload('box.kml', placemarks(floor, wall, wall, area('-87,15,0 -86,15,0 -87,15,0')))
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  assert.deepEqual([reply.body.layers[0].features, reply.body.layers[0].skipped], [1, 3])
  assert.match(reply.body.warnings.join(), /Vertical walls were not imported: 2\./)
})

test('invalid geometries are repaired or reported', async () => {
  const bowtie = { type: 'Feature', properties: { id: 1 }, geometry: { type: 'Polygon', coordinates: [[[-87, 15], [-86, 16], [-86, 15], [-87, 16], [-87, 15]]] } }
  const reply = await upload('mixto.geojson', collection(
    bowtie, point([-87, 15]), { type: 'Feature', properties: {}, geometry: null },
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 1]]] } }, point(['x', 1]),
  ))
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  assert.deepEqual([reply.body.layers[0].features, reply.body.layers[0].repaired, reply.body.layers[0].skipped], [2, 1, 3])
  const [repaired] = (await geojson('mixto')).features
  assert.equal(repaired.geometry.type, 'MultiPolygon')
  assert.deepEqual(repaired.properties, { id: 1 })
})

test('each layer says whether it has points, lines or areas', async () => {
  const feature = (geometry: object | null) => ({ type: 'Feature', properties: { type: 'Polygon' }, geometry })
  const line = { type: 'LineString', coordinates: [[-87, 15], [-86, 16]] }
  const area = { type: 'Polygon', coordinates: [[[-87, 15], [-86, 15], [-86, 16], [-87, 15]]] }
  const spot = { type: 'Point', coordinates: [-87, 15] }
  const several = (...geometries: object[]) => ({ type: 'GeometryCollection', geometries })
  const cases: [string[], ...(object | null)[]][] = [
    [['point'], spot], [['point'], { type: 'MultiPoint', coordinates: [[-87, 15], [-86, 15]] }, null],
    [['line'], line], [['line'], { type: 'MultiLineString', coordinates: [line.coordinates] }],
    [['polygon'], area], [['polygon'], { type: 'MultiPolygon', coordinates: [area.coordinates] }],
    [['point', 'line', 'polygon'], area, line, spot], [['point', 'line'], several(line, spot)], [['line', 'polygon'], several(several(area), line)],
    [[], null], [[]],
  ]
  for (const [shapes, ...geometries] of cases) {
    // As it is stored, without the changes that importing makes.
    await pool.query("UPDATE layers SET geojson = $1 WHERE project_slug = 'map'", [collection(...geometries.map(feature))])
    const { body } = await send('GET', '/api/projects/map')
    assert.deepEqual(body.layers.map((layer: any) => layer.shapes), [shapes], JSON.stringify(geometries))
  }
  const { body } = await upload('demo.geojson', sample('demo.geojson'))
  assert.deepEqual(body.project.layers.map((layer: any) => layer.shapes), [['point', 'polygon'], []])
})

test('an unknown coordinate system asks for its EPSG code instead of guessing', async () => {
  const reply = await upload('demo.zip', without('demo.prj'))
  assert.deepEqual([reply.status, reply.body.needsEpsg], [422, true])
  assert.match(reply.body.error, /\.prj/)
  assert.equal((await upload('demo.zip', without('demo.prj'), 32616)).status, 201)
  assert.deepEqual((await geojson('demo')).features[0].geometry.coordinates[0].map(String).includes('-86.32,15.27'), true)

  const projected = collection(point([573000, 1688000]))
  const unknown = await upload('utm.geojson', projected)
  assert.deepEqual([unknown.status, unknown.body.needsEpsg], [422, true])
  assert.equal((await upload('utm.geojson', projected, 32616)).status, 201)
  assert.equal((await upload('utm.geojson', projected, 4326)).body.needsEpsg, true)
  assert.equal((await upload('utm.geojson', projected, 999999)).body.needsEpsg, true)
  const linked = { ...projected, crs: { type: 'name', properties: { name: 'http://example.com/crs' } } }
  assert.equal((await upload('enlace.geojson', linked)).body.needsEpsg, true)
})

test('the qOLS export lands on its runway', async () => {
  const reply = await upload('runway.geojson', {
    ...collection({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[994757.33, 1010676.45, 2548], [991734.77, 1012959.67, 2548]] } }),
    crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::3116' } },
  })
  assert.equal(reply.status, 201, JSON.stringify(reply.body))
  const [[longitude, latitude, height]] = (await geojson('runway')).features[0].geometry.coordinates
  assert.ok(Math.abs(longitude + 74.13) < 0.05 && Math.abs(latitude - 4.69) < 0.05, `${longitude}, ${latitude}`)
  assert.equal(height, 2548)
})

test('damaged and unsafe files explain what to fix and leave nothing behind', async () => {
  const cases: [string, string | Buffer, RegExp][] = [
    ['a.zip', without('demo.dbf'), /Missing from the ZIP: demo\.dbf/],
    ['a.zip', without('demo.dbf', 'demo.shx'), /Missing from the ZIP: demo\.shx, demo\.dbf/],
    ['a.zip', without('demo.shp'), /any \.shp file/],
    ['a.zip', zip("for name, data in files.items(): out.writestr('../' + name, data)"), /paths/],
    ['a.zip', zip("out.writestr('a.shp', bytes(101 * 1024 * 1024))"), /100 MB/],
    ['a.zip', zip("for name, data in files.items(): out.writestr(name, b'broken' if name.endswith('.shp') else data)"), /damaged/],
    ['a.zip', 'not a zip', /valid ZIP/],
    ['a.kml', '<kml><Document><Placemark></kml>', /malformed at line 1/],
    ['a.kml', '<html/>', /is not KML/],
    ['a.kml', '<kml><Document/></kml>', /no features/],
    ['a.geojson', '{"type": "FeatureCollection",\n "features": [}', /line 2/],
    ['a.geojson', '{"hello": 1}', /is not GeoJSON/],
    ['a.geojson', '[]', /is not GeoJSON/],
    ['a.geojson', '{"type":"FeatureCollection","features":[]}', /no features/],
    ['a.geojson', Buffer.from([0x7b, 0xff, 0xfe]), /UTF-8/],
    ['a.geojson', sample('demo.kml'), /malformed/],
    ['a.geojson', JSON.stringify(collection(point([1, 1], { a: '\0' }))), /characters/],
    ['a.geojson', '', /empty/],
    ['a.shp', 'x', /as a ZIP/],
    ['a.gpx', 'x', /KML, KMZ or GeoJSON/],
    ['sinextension', 'x', /KML, KMZ or GeoJSON/],
  ]
  for (const [name, body, message] of cases) {
    const reply = await upload(name, body)
    assert.equal(reply.status, 422, `${name}: ${JSON.stringify(reply.body)}`)
    assert.match(reply.body.error, message)
  }
  assert.equal((await upload('a.kml', Buffer.alloc(26 * 1024 * 1024))).status, 413)
  const bomb = `<!DOCTYPE kml [<!ENTITY a "${'x'.repeat(1000)}">${[...'bcdefgh'].map((name, i) => `<!ENTITY ${name} "${`&${'abcdefgh'[i]};`.repeat(20)}">`).join('')}]><kml><Document><name>&h;</name></Document></kml>`
  assert.equal((await upload('bomba.kml', bomb)).status, 422)
  assert.equal((await pool.query('SELECT 1 FROM imports')).rowCount, 0)
  assert.equal((await pool.query('SELECT 1 FROM layers')).rowCount, 1)
})

test('messages are in English, or in Spanish when asked', async () => {
  const name = `/api/projects/map/imports?name=`
  const broken = () => Buffer.from(without('demo.dbf'))
  assert.equal((await send('POST', `${name}a.zip`, broken())).body.error, 'Missing from the ZIP: demo.dbf.')
  for (const language of ['es', 'es-HN,es;q=0.9']) {
    assert.equal((await send('POST', `${name}a.zip`, broken(), { 'accept-language': language })).body.error, 'En el ZIP falta: demo.dbf.')
  }
  const kml = await send('POST', `${name}demo.kml`, Buffer.from(sample('demo.kml')), { 'accept-language': 'es' })
  assert.match(kml.body.warnings.join(), /alturas/)
  assert.equal((await send('GET', '/api/nothing', undefined, { 'accept-language': 'fr' })).body.error, 'Route not found.')

  // Type checking does not see what convert.py writes: every text must have a translation.
  const script = readFileSync(new URL('../src/convert.py', import.meta.url), 'utf8')
  const keys = [...script.matchAll(/^.*"([A-Z{][^"]+\.)".*$/gm)].filter(([line]) => !line.includes('"""')).map(([, key]) => key)
  assert.ok(keys.length > 30, `${keys.length}`)
  assert.deepEqual(keys.filter((key) => !Object.hasOwn(spanish, key)), [])
})

test('layers can be renamed, styled, hidden, reordered and deleted', async () => {
  await upload('demo.geojson', sample('demo.geojson'))
  const imported = await upload('demo.geojson', sample('demo.geojson'))
  const ids = (project: any) => project.layers.map(({ id }: any) => id)
  assert.deepEqual(ids(imported.body.project), ['demo-2', 'demo', 'area'])

  const path = '/api/projects/map/layers'
  const ordered = await send('PUT', `${path}/order`, { ids: ['area', 'demo-2', 'demo'] })
  assert.deepEqual(ids(ordered.body), ['area', 'demo-2', 'demo'])
  for (const wrong of [['area', 'demo'], ['area', 'area', 'demo'], ['area', 'demo', 'other']]) {
    assert.equal((await send('PUT', `${path}/order`, { ids: wrong })).status, 409)
  }
  assert.equal((await send('PUT', `${path}/order`, { ids: 'area' })).status, 422)

  const style = { color: '#FF8800', fillOpacity: 0.5, outline: 'dashed', lineWidth: 4.5, icon: 'plane' }
  const changed = await send('PATCH', `${path}/demo`, { name: 'Pistas', style, visible: false })
  assert.deepEqual(changed.body.layers[2], { id: 'demo', name: 'Pistas', visible: false, group: null, shapes: ['point', 'polygon'], hiddenFields: [], table: false, style: { ...style, color: '#ff8800' } })
  const chart = { ...changed.body.layers[2].style, icon: 'vor-dme', iconOutline: '#abcdef' }
  assert.deepEqual((await send('PATCH', `${path}/demo`, { style: chart })).body.layers[2].style, chart)
  for (const bad of [{}, { name: '' }, { visible: 1 }, { style: { ...style, color: 'red' } }, { style: { ...style, fillOpacity: 2 } }, { style: { color: '#ffffff' } }, { style: { ...style, outline: 'dotted' } }, { style: { ...style, lineWidth: 0 } }, { style: { ...style, lineWidth: 21 } }, { style: { ...style, lineWidth: '4' } }, { style: { ...style, icon: 'toString' } }]) {
    assert.equal((await send('PATCH', `${path}/demo`, bad)).status, 422, JSON.stringify(bad))
  }
  assert.equal((await send('PATCH', `${path}/other`, { visible: true })).status, 404)

  assert.deepEqual(ids((await send('DELETE', `${path}/demo`)).body), ['area', 'demo-2'])
  assert.equal((await pool.query('SELECT 1 FROM imports')).rowCount, 1)
  assert.equal((await send('GET', `${path}/demo/geojson`)).status, 404)
})

test('a layer can be colored by the values of one attribute', async () => {
  await upload('zones.geojson', collection(
    point([-87, 15], { type_area: 'P' }), point([-87, 15], { type_area: 'R' }), point([-87, 15], { type_area: 'P' }),
  ))
  const path = '/api/projects/map/layers/zones'
  const style = { color: '#000000', fillOpacity: 0.2, outline: 'none' }
  const by = { field: 'type_area', colors: [{ value: 'P', color: '#E81D1A' }, { value: 'R', color: '#ff4300', label: 'Restringida' }] }
  const saved = await send('PATCH', path, { style: { ...style, by } })
  assert.deepEqual(saved.body.layers[0].style, { ...style, by: { ...by, colors: [{ value: 'P', color: '#e81d1a' }, by.colors[1]] } })

  const colors = (count: number) => Array.from({ length: count }, (_, index) => ({ value: `${index}`, color: '#ffffff' }))
  assert.equal((await send('PATCH', path, { style: { ...style, by: { field: 'f', colors: colors(20) } } })).status, 200)
  for (const bad of [
    {}, { field: '', colors: by.colors }, { field: 'a\0', colors: by.colors }, { field: 'f', colors: [] },
    { field: 'f', colors: colors(21) }, { field: 'f', colors: [by.colors[0], by.colors[0]] },
    { field: 'f', colors: [{ value: 'P', color: 'red' }] }, { field: 'f', colors: [{ value: 5, color: '#ffffff' }] },
    { field: 'f', colors: [{ value: '\ud800', color: '#ffffff' }] }, { field: 'f', colors: [{ ...by.colors[0], label: 5 }] },
    { field: 'f', colors: [{ ...by.colors[0], label: 'x'.repeat(201) }] },
    { field: 'f', colors: [{ ...by.colors[0], icon: 'toString' }] },
  ]) {
    assert.equal((await send('PATCH', path, { style: { ...style, by: bad } })).status, 422, JSON.stringify(bad))
  }
  assert.equal((await send('PATCH', path, { style: { ...style, by: 'type_area' } })).status, 400)
  const blank = await send('PATCH', path, { style: { ...style, by: { field: 'f', colors: [{ ...by.colors[1], label: ' ' }] } } })
  assert.deepEqual(blank.body.layers[0].style.by.colors, [{ value: 'R', color: '#ff4300' }])
  // Without the field, the layer goes back to a single color.
  assert.deepEqual((await send('PATCH', path, { style })).body.layers[0].style, style)
})

test('a layer can be labeled with one attribute', async () => {
  await upload('towers.geojson', collection(point([-87, 15], { name: 'Tower 1' })))
  const path = '/api/projects/map/layers/towers'
  const style = { color: '#000000', fillOpacity: 0.2, outline: 'none' }
  const label = { field: 'name', font: 'serif', size: 14, color: '#17171B', halo: 'wide', haloColor: '#FFFFFF' }
  const save = (label?: unknown) => send('PATCH', path, { style: { ...style, label } })

  const saved = await save({ ...label, extra: 1 })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  assert.deepEqual(saved.body.layers[0].style, { ...style, label: { ...label, color: '#17171b', haloColor: '#ffffff' } })
  for (const bad of [
    {}, { ...label, field: '' }, { ...label, field: 5 }, { ...label, font: 'Arial; color: red' }, { ...label, font: 'toString' },
    { ...label, size: 7 }, { ...label, size: 41 }, { ...label, size: 12.5 }, { ...label, size: '14' },
    { ...label, color: 'red' }, { ...label, halo: 'huge' }, { ...label, haloColor: undefined },
  ]) {
    assert.equal((await save(bad)).status, 422, JSON.stringify(bad))
  }
  assert.equal((await save('name')).status, 400)
  assert.equal((await save({ ...label, size: 41 })).body.error, 'The text size must be between 8 and 40.')
  assert.deepEqual((await save()).body.layers[0].style, style)
})

test('the fields of a layer list their most frequent values', async () => {
  await upload('radios.geojson', collection(
    point([-87, 15], { radio: 5, nombre: 'Uno', nota: 'x'.repeat(201), vacio: null }),
    point([-87, 15], { radio: '5', nombre: 'Dos', lista: [1], vacio: '' }),
    point([-87, 15], { radio: 1.5, nombre: 'Tres', activo: true }),
  ))
  const fields = await send('GET', '/api/projects/map/layers/radios/fields')
  assert.deepEqual(fields.body, [
    { name: 'activo', total: 1, values: [{ value: 'true', features: 1 }] },
    { name: 'nombre', total: 3, values: ['Dos', 'Tres', 'Uno'].map((value) => ({ value, features: 1 })) },
    // The number 5 and the text "5" are the same value.
    { name: 'radio', total: 2, values: [{ value: '5', features: 2 }, { value: '1.5', features: 1 }] },
  ])

  await upload('many.geojson', collection(...Array.from({ length: 25 }, (_, index) => point([-87, 15], { n: index }))))
  const [many] = (await send('GET', '/api/projects/map/layers/many/fields')).body
  assert.deepEqual([many.total, many.values.length], [25, 20])
  assert.equal((await send('GET', '/api/projects/map/layers/other/fields')).status, 404)
})

test('a layer hides the attributes that its editors choose', async () => {
  await upload('radios.geojson', collection(point([-87, 15], { name: 'Uno', nota: 'x'.repeat(201), gml_id: null }), point([-87, 15], { tipo: 'VOR' })))
  const path = '/api/projects/map/layers/radios'
  // All of them, also the ones that are too long to classify, in the order of the map.
  assert.deepEqual((await send('GET', `${path}/attributes`)).body, ['name', 'nota', 'tipo', 'gml_id'])
  assert.equal((await send('GET', '/api/projects/map/layers/other/attributes')).status, 404)

  const hidden = (await send('PATCH', path, { hiddenFields: ['nota', 'gml_id', 'nota'] })).body.layers[0]
  assert.deepEqual(hidden.hiddenFields, ['nota', 'gml_id'])
  assert.deepEqual((await send('PATCH', path, { name: 'Radios 2' })).body.layers[0].hiddenFields, ['nota', 'gml_id'])
  assert.ok('nota' in (await geojson('radios')).features[0].properties)
  for (const hiddenFields of ['nota', [5], ['a\0b'], ['\ud800'], Array.from({ length: 501 }, (_, index) => `${index}`)]) {
    assert.equal((await send('PATCH', path, { hiddenFields })).status, 422, JSON.stringify(hiddenFields).slice(0, 40))
  }
  assert.deepEqual((await send('PATCH', path, { hiddenFields: [] })).body.layers[0].hiddenFields, [])
})

test('the editors of a layer decide whether its attribute table can be opened', async () => {
  await upload('radios.geojson', collection(point([-87, 15], { name: 'Uno' })))
  const path = '/api/projects/map/layers/radios'
  assert.equal((await send('PATCH', path, { table: true })).body.layers[0].table, true)
  assert.equal((await send('PATCH', path, { visible: false })).body.layers[0].table, true)
  for (const table of [null, 1, 'true']) assert.equal((await send('PATCH', path, { table })).status, 422, String(table))
  assert.equal((await send('PATCH', path, { table: false })).body.layers[0].table, false)
})

test('the original file is kept until its last layer is deleted', async () => {
  const two = `<kml><Folder><name>A</name><Placemark><Point><coordinates>1,1</coordinates></Point></Placemark></Folder>
    <Folder><name>B</name><Placemark><Point><coordinates>1,1</coordinates></Point></Placemark></Folder></kml>`.replace('<kml>', '<kml><Document>').replace('</kml>', '</Document></kml>')
  assert.equal((await upload('two.kml', two)).status, 201)
  const { rows: [saved] } = await pool.query('SELECT file_name, format, source_crs, original FROM imports')
  assert.deepEqual([saved.file_name, saved.format, saved.source_crs, saved.original.toString()], ['two.kml', 'kml', 'EPSG:4326', two])
  await send('DELETE', '/api/projects/map/layers/a')
  assert.equal((await pool.query('SELECT 1 FROM imports')).rowCount, 1)
  await send('DELETE', '/api/projects/map/layers/b')
  assert.equal((await pool.query('SELECT 1 FROM imports')).rowCount, 0)
})

test('simultaneous imports keep every layer and a clean order', async () => {
  const replies = await Promise.all([1, 2, 3].map(() => upload('demo.geojson', sample('demo.geojson'))))
  assert.deepEqual(replies.map(({ status }) => status), [201, 201, 201])
  const { rows } = await pool.query('SELECT id, position FROM layers ORDER BY position')
  assert.deepEqual(rows.map(({ position }) => position), [0, 1, 2, 3])
  assert.equal(rows[3].id, 'area')
})

test('a KMZ gives the same layers as its KML', async () => {
  const kmz = (...names: string[]) => zip(`import pathlib
kml = pathlib.Path(sys.argv[1]).with_name('demo.kml').read_bytes()
for name in ${JSON.stringify(names)}: out.writestr(name, kml if 'other' not in name else b'<kml/>')`)
  const plain = await upload('demo.kml', sample('demo.kml'))
  const packed = await upload('Demo.KMZ', kmz('images/icon.png', 'other/other.kml', 'doc.kml'))
  assert.equal(packed.status, 201)
  assert.deepEqual(await geojson(packed.body.layers[0].id), await geojson(plain.body.layers[0].id))
  assert.equal((await upload('demo.kmz', kmz('folder/map.kml', 'folder/deeper/other.kml'))).status, 201)
  for (const [body, message] of [
    [kmz('photo.png'), /does not contain any \.kml/],
    [kmz('doc.kml').subarray(0, 300), /malformed|damaged/],
    [zip(`out.writestr('doc.kml', b' ' * (101 * 1024 * 1024))`), /exceed 100 MB/],
  ] as const) {
    const reply = await upload('bad.kmz', body)
    assert.equal(reply.status, 422)
    assert.match(reply.body.error, message)
  }
})

test('emptying the recycle bin removes the layers, originals and access of a project', async () => {
  await upload('demo.geojson', sample('demo.geojson'))
  // Someone who only edits a project had it shared with them: they cannot delete it.
  assert.equal((await send('GET', '/api/projects/map')).body.canManage, false)
  assert.equal((await send('DELETE', '/api/projects/map')).status, 403)
  await pool.query("UPDATE projects SET created_by = (SELECT id FROM users WHERE email = 'editor@visor.test')")
  assert.equal((await send('GET', '/api/projects/map')).body.canManage, true)
  assert.equal((await send('DELETE', '/api/projects/map')).status, 204)
  assert.equal((await send('GET', '/api/projects/map')).status, 404)
  await pool.query("UPDATE projects SET deleted_at = now() - interval '30 days'")
  await emptyRecycleBin(pool)
  const { rows: [left] } = await pool.query(
    'SELECT (SELECT count(*) FROM layers)::int + (SELECT count(*) FROM imports)::int + (SELECT count(*) FROM project_access)::int AS total')
  assert.equal(left.total, 0)
})

/** A KML with one folder, and one point, for each name. */
const folders = (...names: string[]) => `<kml><Document>${names.map((name) =>
  `<Folder><name>${name}</name><Placemark><Point><coordinates>1,1</coordinates></Point></Placemark></Folder>`).join('')}</Document></kml>`
/** The layers in order, each with the name of its group. */
const grouped = (project: any) => project.layers.map(({ id, group }: any) =>
  [id, group && project.groups.find((entry: any) => entry.id === group).name])

test('a file with several layers groups them under its name', async () => {
  const kml = await upload('VOR Coverage - 12000 ft AMSL.kml', folders('Strong', 'Weak'))
  assert.equal(kml.status, 201, JSON.stringify(kml.body))
  const vor = 'VOR Coverage - 12000 ft AMSL'
  assert.deepEqual(grouped(kml.body.project), [['strong', vor], ['weak', vor], ['area', null]])

  const shapefiles = await upload('two.v2.zip', zip(`for name, data in files.items():
  out.writestr(name, data)
  out.writestr(name.replace('demo', 'other'), data)`))
  assert.equal(shapefiles.status, 201, JSON.stringify(shapefiles.body))
  assert.deepEqual(grouped(shapefiles.body.project).slice(0, 3), [['demo', 'two.v2'], ['other', 'two.v2'], ['strong', vor]])

  // One layer needs no group, even if the file had an empty folder too.
  const single = await upload('single.kml', folders('Only').replace('</Document>', '<Folder><name>Empty</name><Placemark/></Folder></Document>'))
  assert.deepEqual(grouped(single.body.project)[0], ['only', null])
  assert.equal(single.body.project.groups.length, 2)

  // The same file again is another group.
  const twin = await upload('VOR Coverage - 12000 ft AMSL.kml', folders('Strong', 'Weak'))
  assert.equal(new Set(twin.body.project.layers.map(({ group }: any) => group)).size, 4)
})

test('a KML with more folders than layers fit is one layer that keeps the folders', async () => {
  const names = Array.from({ length: 51 }, (_, index) => `Area ${index + 1}`)
  const most = await upload('fifty.kml', folders(...names.slice(1)).replace('</Document>', '<Folder><name>Empty</name><Placemark/></Folder></Document>'))
  assert.equal(most.status, 201, JSON.stringify(most.body))
  assert.equal(most.body.layers.length, 50)

  const styled = folders(...names).replace('<Placemark>', '<Placemark><name>First</name><Style><LineStyle><color>ff0000ff</color></LineStyle></Style>')
  const one = await upload('Airspace boxes.kml', styled)
  assert.equal(one.status, 201, JSON.stringify(one.body))
  assert.deepEqual(one.body.layers.map(({ name, features }: any) => [name, features]), [['Airspace boxes', 51]])
  assert.deepEqual([one.body.project.layers[0].group, one.body.project.layers[0].style.color], [null, '#ff0000'])
  assert.match(one.body.warnings.join(), /has 51 folders, and at most 50 .* the attribute folder says/)
  const { features } = await geojson('airspace-boxes')
  assert.deepEqual(features.map(({ properties }: any) => properties.folder), names)
  assert.equal(features[0].properties.name, 'First')

  // An attribute of the file with that name is not lost.
  await upload('own.kml', styled.replace('<Style>', '<ExtendedData><Data name="folder"><value>Mine</value></Data></ExtendedData><Style>'))
  assert.deepEqual((await geojson('own')).features[0].properties, { name: 'First', folder: 'Mine', folder_: 'Area 1' })
})

test('a group stays together and goes away with its last layer', async () => {
  await upload('pair.kml', folders('A', 'B'))
  const path = '/api/projects/map/layers'
  const order = (...ids: string[]) => send('PUT', `${path}/order`, { ids })
  assert.equal((await order('a', 'area', 'b')).status, 409)
  assert.deepEqual(grouped((await order('area', 'b', 'a')).body), [['area', null], ['b', 'pair'], ['a', 'pair']])

  assert.deepEqual(grouped((await send('DELETE', `${path}/b`)).body), [['area', null], ['a', 'pair']])
  const { body } = await send('DELETE', `${path}/a`)
  assert.deepEqual([body.layers.length, body.groups], [1, []])
  assert.equal((await pool.query('SELECT 1 FROM layer_groups')).rowCount, 0)

  await upload('pair.kml', folders('A', 'B'))
  await pool.query("DELETE FROM projects WHERE slug = 'map'")
  assert.equal((await pool.query('SELECT 1 FROM layer_groups')).rowCount, 0)
})

test('layers can be grouped, moved between groups and ungrouped', async () => {
  await upload('pair.kml', folders('A', 'B'))
  const path = '/api/projects/map/layers/order'
  const order = (ids: string[], group: unknown) => send('PUT', path, { ids, group })
  const created = await order(['area', 'b', 'a'], { layers: ['area', 'b'], name: ' Aeronautical Data ' })
  assert.deepEqual(grouped(created.body), [['area', 'Aeronautical Data'], ['b', 'Aeronautical Data'], ['a', 'pair']])

  const named = (name: string) => created.body.groups.find((entry: any) => entry.name === name).id
  const [data, pair] = [named('Aeronautical Data'), named('pair')]
  assert.deepEqual(grouped((await send('PATCH', `/api/projects/map/groups/${data}`, { name: 'AIP' })).body), [['area', 'AIP'], ['b', 'AIP'], ['a', 'pair']])
  assert.equal((await send('PATCH', `/api/projects/map/groups/${data}`, { name: ' ' })).status, 422)
  assert.equal((await send('PATCH', '/api/projects/map/groups/missing', { name: 'AIP' })).status, 404)

  // Nothing changes if a group would be split, or a layer or group is gone.
  for (const [ids, group] of [
    [['area', 'b', 'a'], { layers: ['area'], to: pair }], [['area', 'b', 'a'], { layers: ['missing'], to: data }],
    [['area', 'b', 'a'], { layers: ['a'], to: 'missing' }], [['area', 'a'], { layers: ['area', 'a'], name: 'Lost' }],
  ] as [string[], unknown][]) assert.equal((await order(ids, group)).status, 409)
  for (const group of [{ layers: [], to: null }, { layers: ['a'] }, { layers: 'a', to: null }, { layers: ['a'], name: '' }]) {
    assert.equal((await order(['area', 'b', 'a'], group)).status, 422, JSON.stringify(group))
  }
  assert.deepEqual(grouped((await send('GET', '/api/projects/map')).body), [['area', 'AIP'], ['b', 'AIP'], ['a', 'pair']])

  // The last layer to leave takes its group away.
  const moved = await order(['area', 'b', 'a'], { layers: ['a'], to: data })
  assert.deepEqual([grouped(moved.body), moved.body.groups], [[['area', 'AIP'], ['b', 'AIP'], ['a', 'AIP']], [{ id: data, name: 'AIP' }]])
  const loose = await order(['b', 'area', 'a'], { layers: ['area', 'b', 'a'], to: null })
  assert.deepEqual([grouped(loose.body), loose.body.groups], [[['b', null], ['area', null], ['a', null]], []])
})

test('layers imported before the groups are grouped if they are still together', async () => {
  await addProject(pool, 'another')
  await upload('together.kml', folders('A', 'B', 'C'))
  await upload('apart.kml', folders('D', 'E'))
  await upload('single.kml', folders('F'))
  // As the previous version left them: with gaps between positions and layers moved anywhere.
  await pool.query('ALTER TABLE layers DROP COLUMN group_id; DROP TABLE layer_groups')
  await pool.query("DELETE FROM schema_migrations WHERE name LIKE '013%'")
  for (const [position, id] of ['d', 'f', 'e', 'c', 'a', 'b', 'area'].entries()) {
    await pool.query("UPDATE layers SET position = $1 WHERE project_slug = 'map' AND id = $2", [position * 3, id])
  }
  await migrate(pool)
  assert.deepEqual(grouped((await send('GET', '/api/projects/map')).body), [
    ['d', null], ['f', null], ['e', null], ['c', 'together'], ['a', 'together'], ['b', 'together'], ['area', null],
  ])
})
