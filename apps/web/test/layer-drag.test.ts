import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { dropAt, dropped } from '../src/layer-drag.ts'
import type { Dragged, Drop, Row } from '../src/layer-drag.ts'
import { blocksOf } from '../src/layer-groups.ts'

const layer = (id: string, group: string | null = null): LayerSummary =>
  ({ id, name: id, visible: true, group, shapes: ['point'], hiddenFields: [], table: false, style: { color: '#000000', fillOpacity: 1, outline: 'none' } })
const blocks = blocksOf([layer('a'), layer('b', 'g'), layer('c', 'g'), layer('d'), layer('e', 'h')], [{ id: 'g', name: 'G' }, { id: 'h', name: 'H' }])
const one = (id: string): Dragged => ({ kind: 'layer', id })
const group = (id: string): Dragged => ({ kind: 'group', id })
// Each entry is 10 px high: a, G, b, c, d, H, e.
const rows = [one('a'), group('g'), one('b'), one('c'), one('d'), group('h'), one('e')].map((entry, index): Row => ({ ...entry, top: index * 10, bottom: index * 10 + 10 }))
const at = (dragged: Dragged, y: number, list = rows) => {
  const drop = dropAt(list, blocks, dragged, y)
  return drop && `${drop.edge} ${drop.kind} ${drop.id}`
}

test('a layer can be dropped beside another, in a group or out of it', () => {
  assert.deepEqual([-5, 2, 8, 12, 18, 22, 38, 52, 58, 68].map((y) => at(one('d'), y)), [
    'before layer a', 'before layer a', 'after layer a', 'before group g', 'into group g', 'before layer b', 'after layer c',
    'before group h', 'into group h', 'after layer e',
  ])
  // Below the list it leaves the last group.
  assert.equal(at(one('d'), 90), 'after group h')
  assert.equal(at(one('d'), 90, rows.slice(0, 6)), 'after group h')
  assert.equal(dropAt([], [], one('d'), 5), null)
})

test('a group only goes between groups and loose layers', () => {
  assert.deepEqual([2, 8, 12, 28, 38, 42, 90].map((y) => at(group('h'), y)), [
    'before layer a', 'after layer a', 'before group g', 'after group g', 'after group g', 'before layer d', 'after group h',
  ])
})

test('dropping changes the order and the group', () => {
  const drop = (dragged: Dragged, edge: Drop['edge'], beside: Dragged) => {
    const result = dropped(blocks, dragged, { ...beside, edge })
    return result && `${result.layers.map(({ id }) => id).join('')} ${result.to}`
  }
  assert.equal(drop(one('a'), 'after', one('d')), 'bcdae null')
  assert.equal(drop(one('a'), 'into', group('g')), 'abcde g')
  assert.equal(drop(one('d'), 'before', one('c')), 'abdce g')
  assert.equal(drop(one('b'), 'after', one('e')), 'acdeb h')
  assert.equal(drop(one('b'), 'before', group('g')), 'abcde null')
  assert.equal(drop(one('c'), 'after', group('g')), 'abcde null')
  assert.equal(drop(one('e'), 'after', group('h')), 'abcde null')
  assert.equal(drop(group('g'), 'after', one('d')), 'adbce g')
  assert.equal(drop(group('h'), 'before', one('a')), 'eabcd h')
  // Nothing to save.
  assert.equal(drop(one('a'), 'before', group('g')), null)
  assert.equal(drop(one('b'), 'before', one('c')), null)
  assert.equal(drop(one('b'), 'into', group('g')), null)
  assert.equal(drop(group('g'), 'after', group('g')), null)
  assert.equal(drop(one('x'), 'after', one('a')), null)
})
