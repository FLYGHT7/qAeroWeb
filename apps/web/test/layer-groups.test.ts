import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { blocksOf, moved } from '../src/layer-groups.ts'

const layer = (id: string, group: string | null = null): LayerSummary =>
  ({ id, name: id, visible: true, group, shapes: ['point'], hiddenFields: [], table: false, style: { color: '#000000', fillOpacity: 1, outline: 'none' } })
const groups = [{ id: 'g', name: 'Same' }, { id: 'h', name: 'Same' }]
const ids = (blocks: ReturnType<typeof blocksOf>) => blocks.map(({ group, layers }) => [group?.id ?? null, ...layers.map(({ id }) => id)])

test('layers are joined by group, in their order', () => {
  const blocks = blocksOf([layer('a'), layer('b', 'g'), layer('c', 'g'), layer('d', 'h'), layer('e'), layer('f')], groups)
  assert.deepEqual(ids(blocks), [[null, 'a'], ['g', 'b', 'c'], ['h', 'd'], [null, 'e'], [null, 'f']])
  assert.deepEqual(blocksOf([], groups), [])
})

test('a loose layer jumps over a whole group, and a group moves as one', () => {
  const blocks = blocksOf([layer('a'), layer('b', 'g'), layer('c', 'g'), layer('d')], groups)
  assert.deepEqual(ids(moved(blocks, 0, 1)), [['g', 'b', 'c'], [null, 'a'], [null, 'd']])
  assert.deepEqual(ids(moved(blocks, 1, 1)), [[null, 'a'], [null, 'd'], ['g', 'b', 'c']])
  assert.deepEqual(moved(['x', 'y', 'z'], 2, -1), ['x', 'z', 'y'])
})
