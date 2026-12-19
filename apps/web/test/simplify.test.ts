import assert from 'node:assert/strict'
import { test } from 'node:test'
import { simplify } from '../src/simplify.ts'

const at = (x: number, y: number) => ({ x, y, z: 0 })

test('only points within the tolerance are removed', () => {
  const line = [at(0, 0), at(50, 1.9), at(100, 0), at(150, 30), at(200, 0)]
  assert.deepEqual(simplify(line, 2), [line[0], line[2], line[3], line[4]])
  assert.deepEqual(simplify(line, 0.5), line)
})

test('a closed ring keeps its shape', () => {
  const ring = [at(0, 0), at(100, 0), at(100, 100), at(50, 100.5), at(0, 100), at(0, 0)]
  assert.deepEqual(simplify(ring, 2), [ring[0], ring[1], ring[2], ring[4], ring[5]])
})
