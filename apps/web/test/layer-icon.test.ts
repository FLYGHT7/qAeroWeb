import assert from 'node:assert/strict'
import { test } from 'node:test'
import { iconChooser } from '../src/layer-icon.ts'

test('each value gets its icon and the rest use the one of the layer', () => {
  const style = { color: '#000000', fillOpacity: 1, outline: 'none' as const, icon: 'plane' as const }
  const by = { field: 'type', colors: [{ value: '5', color: '#ff00e2', icon: 'vor' as const }, { value: 'x', color: '#ffffff' }] }
  const icon = iconChooser({ ...style, by })
  assert.deepEqual([5, '5', 'x', 'other', null].map((type) => icon({ type })), ['vor', 'vor', 'plane', 'plane', 'plane'])
  assert.equal(icon({}), 'plane')
  assert.equal(iconChooser(style)({ type: 5 }), 'plane')
  assert.equal(iconChooser({ ...style, icon: undefined, by })({ type: 'x' }), undefined)
})
