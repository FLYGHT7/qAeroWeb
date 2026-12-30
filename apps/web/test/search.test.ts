import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { distanceText } from '../src/distance.ts'
import { setLanguage, t } from '../src/language.ts'
import { maximumResults, search } from '../src/search.ts'
import { spanish } from '../src/spanish.ts'
import { spanish as apiSpanish } from '../../api/src/spanish.ts'

const layer = (id: string): LayerSummary => ({ id, name: id, visible: true, group: null, shapes: ['point'], hiddenFields: [], table: false, style: { color: '#ffffff', fillOpacity: 1, outline: 'none' } })
const data: Record<string, object[]> = {
  aero: [{ Nombre: 'La Ceiba', OACI: 'MHLC' }, { Nombre: 'Golosón', Departamento: 'La Ceiba' }, { Nombre: 'Aeródromo Ceiba Sur' }],
  zones: [{ radio: 5 }, { description: 'ceiba '.repeat(60) }],
}
const find = (query: string) => search(query, [layer('aero'), layer('zones')], (id) => data[id] as Record<string, unknown>[], {})

test('search ignores accents and case and puts names first', () => {
  assert.deepEqual(find('  CEIBA ').results.map(({ title, where }) => [title, where?.field]),
    [['La Ceiba', undefined], ['Aeródromo Ceiba Sur', undefined], ['Golosón', 'Departamento']])
  assert.equal(find('la ce').results[0].title, 'La Ceiba')
  assert.equal(find('goloson').results[0].feature.index, 1)
  assert.deepEqual(find('mhlc').results[0].where, { field: 'OACI', value: 'MHLC' })
  assert.deepEqual(find('5').results.map(({ title, feature }) => [title, feature.layerId]), [['Feature 1', 'zones']])
  assert.equal(find('   ').total, 0)
})

test('search skips the values turned off in the legend', () => {
  const classified = { ...layer('a'), style: { ...layer('a').style, by: { field: 'type', colors: [{ value: 'CTR', color: '#ff0000' }] } } }
  const features = [{ name: 'Zone 1', type: 'CTR' }, { name: 'Zone 2', type: 'TMA' }]
  const { results } = search('zone', [classified], () => features, { a: { field: 'type', values: new Set(['CTR']) } })
  assert.deepEqual(results.map(({ title, feature }) => [title, feature.index]), [['Zone 2', 1]])
})

test('search skips the attributes that are not shown', () => {
  const aero = { ...layer('aero'), hiddenFields: ['OACI', 'Nombre'] }
  const { results } = search('mhlc', [aero], () => data.aero as Record<string, unknown>[], {})
  assert.deepEqual(results, [])
  // The name is still the title of the feature.
  assert.equal(search('golosón', [aero], () => data.aero as Record<string, unknown>[], {}).total, 1)
})

test('long result lists are cut but counted', () => {
  const many = Array.from({ length: 80 }, (_, index) => ({ name: `Point ${index}` }))
  const { results, total } = search('point', [layer('a')], () => many, {})
  assert.deepEqual([results.length, total], [maximumResults, 80])
})

test('distances use metres, kilometres and nautical miles', () => {
  assert.equal(distanceText(0), '0 m · 0.00 NM')
  assert.equal(distanceText(926), '926 m · 0.50 NM')
  assert.equal(distanceText(3000), '3.00 km · 1.62 NM')
  assert.equal(distanceText(250_000), '250.0 km · 135.0 NM')
})

test('the viewer starts in English and can change to Spanish', () => {
  assert.equal(t('{count} results', { count: 3 }), '3 results')
  setLanguage('es')
  try {
    assert.equal(t('{count} results', { count: 3 }), '3 resultados')
    assert.equal(distanceText(3000), '3,00 km · 1,62 NM')
    // A name with braces is shown as it is.
    assert.equal(t('Edit {name}', { name: '{name} $&' }), 'Editar {name} $&')
  } finally {
    setLanguage('en')
  }
})

test('every translation keeps the same values', () => {
  const places = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort()
  for (const [english, translated] of Object.entries({ ...spanish, ...apiSpanish })) {
    assert.deepEqual(places(translated), places(english), english)
  }
})
