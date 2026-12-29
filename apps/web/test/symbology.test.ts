import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colorizer, drawingOf, drawnWith, hasOthers, isLight, proposeColors, titleOf } from '../src/symbology.ts'

test('a layer without an attribute has one color', () => {
  assert.equal(colorizer({ color: '#111111', fillOpacity: 1, outline: 'none' as const })({ zona: 'P' }), '#111111')
})

test('each value gets its color and the rest use the color of the layer', () => {
  const color = colorizer({ color: '#000000', fillOpacity: 1, outline: 'none' as const, by: { field: 'radio', colors: [{ value: '5', color: '#ff00e2' }] } })
  assert.deepEqual([5, '5', 3, null, undefined].map((radio) => color({ radio })), ['#ff00e2', '#ff00e2', '#000000', '#000000', '#000000'])
  assert.equal(color({}), '#000000')
  const inherited = colorizer({ color: '#000000', fillOpacity: 1, outline: 'none' as const, by: { field: 'toString', colors: [{ value: 'x', color: '#ffffff' }] } })
  assert.equal(inherited({}), '#000000')
})

test('changing only the opacity does not draw the layer again', () => {
  const style = { color: '#000000', fillOpacity: 0.2, outline: 'none' as const }
  assert.equal(drawingOf({ ...style, fillOpacity: 0.8 }), drawingOf(style))
  assert.notEqual(drawingOf({ ...style, color: '#ffffff' }), drawingOf(style))
  assert.notEqual(drawingOf({ ...style, outline: 'dashed' }), drawingOf(style))
  assert.notEqual(drawingOf({ ...style, by: { field: 'radio', colors: [{ value: '5', color: '#ff00e2' }] } }), drawingOf(style))
})

test('the legend mentions other values only when there are some', () => {
  const style = { color: '#000000', fillOpacity: 1, outline: 'none' as const, by: { field: 'radio', colors: [{ value: '5', color: '#ff00e2' }] } }
  assert.equal(hasOthers(style, [{ radio: 5 }, { radio: '5' }]), false)
  assert.equal(hasOthers(style, [{ radio: 5 }, {}]), true)
  assert.equal(hasOthers({ color: '#000000', fillOpacity: 1, outline: 'none' as const }, [{}]), false)
})

test('each value of the legend can be turned off, and the ones that are not in it all at once', () => {
  const style = { color: '#000000', fillOpacity: 1, outline: 'none' as const, by: { field: 'radio', colors: [{ value: '5', color: '#ff00e2' }, { value: '3', color: '#00ff00' }] } }
  const features = [{ radio: 5 }, { radio: '3' }, { radio: 8 }, {}]
  const drawn = (field: string, ...values: (string | null)[]) => features.map(drawnWith(style, { field, values: new Set(values) }))
  assert.deepEqual(features.map(drawnWith(style, undefined)), [true, true, true, true])
  assert.deepEqual(drawn('radio', '5'), [false, true, true, true])
  assert.deepEqual(drawn('radio', null), [true, true, false, false])
  assert.deepEqual(drawn('radio', '5', '3', null), [false, false, false, false])
  assert.deepEqual(drawn('type', '5', null), [true, true, true, true])
})

test('proposed colors keep the chosen ones and do not repeat', () => {
  const values = Array.from({ length: 20 }, (_, index) => `${index}`)
  const colors = proposeColors(values, { 7: '#f04452' })
  assert.equal(colors[7], '#f04452')
  assert.equal(new Set(Object.values(colors)).size, 20)
})

test('symbols are dark on light colors', () => {
  assert.deepEqual(['#ffffff', '#ffbb00', '#88b337', '#ff3140', '#3b407a', '#000000'].map(isLight), [true, true, true, false, false, false])
})

test('the title comes from the attribute that names the feature', () => {
  assert.equal(titleOf({ gid: 1, AirportNam: 'LA ESPERANZA' }), 'LA ESPERANZA')
  assert.equal(titleOf({ area_name: 'TONCONTIN', name: ' ' }), 'TONCONTIN')
  assert.equal(titleOf({ Estado: 'Aprobado', Proyecto: 'Aurora I' }), 'Aurora I')
  assert.equal(titleOf({ gid: 1 }), '')
})
