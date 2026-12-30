import assert from 'node:assert/strict'
import { test } from 'node:test'
import { columnsOf, rowsOf } from '../src/attribute-table.ts'
import type { Sort } from '../src/attribute-table.ts'

const features = [
  { name: 'Golosón', elev: 49, id: 'a' }, { name: 'Toncontín', elev: '1005', id: 'b' }, { name: 'Zona 10', id: 'c' },
  { name: 'Zona 9', elev: null, note: 'VOR' }, { name: 'Útila', elev: -1.5 }, { name: 'Copán', elev: 'n/a' },
]
const columns = columnsOf(features, ['id'])
const rows = (query = '', sort: Sort = { field: null, descending: false }, drawn = (_: object) => true) =>
  rowsOf(features, columns, drawn, query, sort).map(({ index }) => index)

test('the table has a column for each attribute that is shown', () => {
  assert.deepEqual(columns, ['name', 'elev', 'note'])
  assert.deepEqual(columnsOf([], []), [])
})

test('the rows are sorted by number or text, with the empty ones last', () => {
  assert.deepEqual(rows('', { field: 'elev', descending: false }), [4, 0, 1, 5, 2, 3])
  assert.deepEqual(rows('', { field: 'elev', descending: true }), [5, 1, 0, 4, 2, 3])
  assert.deepEqual(rows('', { field: 'name', descending: false }), [5, 0, 1, 4, 3, 2])
  assert.deepEqual(rows('', { field: null, descending: true }), [5, 4, 3, 2, 1, 0])
})

test('the table filters by what it shows and skips what is not drawn', () => {
  assert.deepEqual(rows(' ZONA '), [2, 3])
  assert.deepEqual(rows('vor'), [3])
  // The id of a feature is hidden, so nothing says why the row would be there.
  assert.deepEqual(rows('b'), [])
  assert.deepEqual(rows('', undefined, (properties) => 'id' in properties), [0, 1, 2])
})
