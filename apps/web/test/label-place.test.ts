import assert from 'node:assert/strict'
import { test } from 'node:test'
import { labelPlace } from '../src/label-place.ts'

const point = (...coordinates: number[]) => ({ type: 'Point', coordinates })
const line = (...coordinates: number[][]) => ({ type: 'LineString', coordinates })
const polygon = (...coordinates: number[][][]) => ({ type: 'Polygon', coordinates })
const square = (x: number, y: number, side: number) => [[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]]

test('the label of a point goes below its marker', () => {
  assert.deepEqual(labelPlace(point(1, 2, 300)), { position: [1, 2], onMarker: true })
  assert.deepEqual(labelPlace({ type: 'MultiPoint', coordinates: [[3, 4], [5, 6]] }), { position: [3, 4], onMarker: true })
})

test('the label of a line goes halfway along it', () => {
  assert.deepEqual(labelPlace(line([0, 0], [2, 0], [2, 6])), { position: [2, 2], onMarker: false })
  assert.deepEqual(labelPlace({ type: 'MultiLineString', coordinates: [[[0, 0], [1, 0]], [[0, 5], [4, 5]]] })?.position, [2, 5])
  // A vertical line, or one with repeated points.
  assert.deepEqual(labelPlace(line([7, 8, 0], [7, 8, 100]))?.position, [7, 8])
  assert.deepEqual(labelPlace(line([0, 0], [0, 0], [4, 0]))?.position, [2, 0])
})

test('the label of an area goes inside it', () => {
  assert.deepEqual(labelPlace(polygon(square(0, 0, 4))), { position: [2, 2], onMarker: false })
  // In a U the center is outside, and in a ring it falls in the hole.
  assert.deepEqual(labelPlace(polygon([[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [4, 2], [4, 10], [0, 10], [0, 0]]))?.position, [2, 5])
  assert.deepEqual(labelPlace(polygon(square(0, 0, 10), square(2, 2, 7)))?.position, [1, 5])
  // Corners exactly at half the height.
  assert.deepEqual(labelPlace(polygon([[0, 1], [1, 0], [2, 1], [1, 2], [0, 1]]))?.position, [1, 1])
  assert.deepEqual(labelPlace({ type: 'MultiPolygon', coordinates: [[square(0, 0, 1)], [square(10, 10, 4)]] })?.position, [12, 12])
  // Without any area.
  assert.deepEqual(labelPlace(polygon([[3, 3], [3, 3], [3, 3], [3, 3]]))?.position, [3, 3])
})

test('a feature with several geometries has a single label, on its point', () => {
  const area = polygon(square(0, 0, 4))
  const path = line([0, 0], [100, 0])
  assert.deepEqual(labelPlace({ type: 'GeometryCollection', geometries: [path, area, point(9, 9)] }), { position: [9, 9], onMarker: true })
  assert.deepEqual(labelPlace({ type: 'GeometryCollection', geometries: [path, { type: 'GeometryCollection', geometries: [area] }] })?.position, [2, 2])
})

test('a feature without geometry has no label', () => {
  assert.equal(labelPlace(null), null)
  assert.equal(labelPlace({ type: 'GeometryCollection', geometries: [] }), null)
})
