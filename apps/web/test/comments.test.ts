import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Comment, Position } from '../../../shared/viewer.ts'
import { addStroke, authorsOf, boundsOfComment, excerpt } from '../src/comments.ts'

const by = (id: string): Comment => ({
  id: `${id}-${Math.random()}`, author: { id, name: id.toUpperCase() }, text: '', geometry: { type: 'Point', coordinates: [0, 0] }, createdAt: '', editedAt: null,
})

test('each author has a color, and keeps it when others arrive', () => {
  const before = authorsOf([by('ana'), by('beto'), by('ana')])
  assert.deepEqual(before.map(({ name, comments }) => [name, comments]), [['ANA', 2], ['BETO', 1]])
  assert.notEqual(before[0].color, before[1].color)
  const after = authorsOf([by('ana'), by('beto'), by('carla')])
  assert.deepEqual(after.slice(0, 2).map(({ color }) => color), before.map(({ color }) => color))
})

test('the map shows the start of a comment in short lines', () => {
  assert.equal(excerpt('Short'), 'Short')
  assert.equal(excerpt(' Check\n\nthis  obstacle '), 'Check this obstacle')
  const long = excerpt('The antenna next to the runway is taller than what the chart says, please measure it again')
  assert.equal(long, 'The antenna next to the\nrunway is taller than what\nthe chart says, please…')
  assert.equal(excerpt('x'.repeat(60)), `${'x'.repeat(26)}\n${'x'.repeat(26)}\n${'x'.repeat(8)}`)
  assert.equal(excerpt(''), '')
})

test('a sketch keeps its strokes until it is full', () => {
  const stroke: Position[] = [[-87.12345678, 15], [-87.2, 15.1]]
  const first = addStroke({ step: 'sketch', strokes: [], full: false }, stroke)
  assert.deepEqual(first, { step: 'sketch', strokes: [[[-87.123457, 15], [-87.2, 15.1]]], full: false })
  assert.deepEqual(addStroke(first, Array.from({ length: 999 }, () => stroke[0])), { ...first, full: true })
  assert.equal(addStroke({ step: 'place' }, stroke)?.step, 'place')
  assert.deepEqual(boundsOfComment({ type: 'MultiLineString', coordinates: [stroke, [[-88, 14], [-87, 14]]] }), [-88, 14, -87, 15.1])
  assert.deepEqual(boundsOfComment({ type: 'Point', coordinates: [1, 2] }), [1, 2, 1, 2])
})
