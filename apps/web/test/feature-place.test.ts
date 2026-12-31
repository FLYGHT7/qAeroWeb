import assert from 'node:assert/strict'
import { test } from 'node:test'
import { popupPlace } from '../src/feature-place.ts'

const popup = { width: 300, height: 200 }
const place = (x: number, y: number, width: number, height = 600) => Object.values(popupPlace({ x, y }, popup, { width, height }))

test('the popup goes beside its point', () => {
  assert.deepEqual(place(100, 50, 900), [114, 64])
  // Without room on the right, on the left. Without room below, as low as it fits.
  assert.deepEqual(place(800, 550, 900), [486, 400])
})

test('the popup goes above or below its point on a narrow map', () => {
  assert.deepEqual(place(180, 100, 344), [30, 114])
  assert.deepEqual(place(180, 500, 344), [30, 286])
})

test('the popup stays in view when its point leaves it', () => {
  assert.deepEqual(place(-500, -80, 900), [0, 0])
  assert.deepEqual(place(2000, 900, 900), [600, 400])
  // Taller than the area: its top and its Close button are still in view.
  assert.deepEqual(place(100, 50, 900, 150), [114, 0])
})
