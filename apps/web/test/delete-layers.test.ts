import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { deleteLayers } from '../src/api.ts'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

/** An API with these layers. `failing` cannot be deleted. */
function api(layers: string[], failing?: string) {
  const calls: string[] = []
  globalThis.fetch = async (input, options) => {
    const id = String(input).split('/layers/')[1]
    calls.push(`${options?.method ?? 'GET'} ${id ?? 'project'}`)
    if (id && id === failing) return Response.json({ error: 'Down for a moment.' }, { status: 503 })
    if (id && !layers.includes(id)) return Response.json({ error: 'This layer no longer exists in the project.' }, { status: 404 })
    layers = layers.filter((layer) => layer !== id)
    return Response.json({ slug: 'map', layers: layers.map((layer) => ({ id: layer })) })
  }
  return calls
}

test('saving deletes every layer, and one that is already gone does not stop it', async () => {
  const calls = api(['a', 'c', 'd'])
  const left: string[][] = []
  await deleteLayers('map', ['a', 'b', 'c'], ({ layers }) => left.push(layers.map(({ id }) => id)))
  assert.deepEqual(calls, ['DELETE a', 'DELETE b', 'GET project', 'DELETE c'])
  assert.deepEqual(left, [['c', 'd'], ['c', 'd'], ['d']])
})

test('an error stops deleting, and what was deleted is known', async () => {
  const calls = api(['a', 'b', 'c'], 'b')
  const left: string[][] = []
  await assert.rejects(deleteLayers('map', ['a', 'b', 'c'], ({ layers }) => left.push(layers.map(({ id }) => id))), /Down for a moment/)
  assert.deepEqual(calls, ['DELETE a', 'DELETE b'])
  assert.deepEqual(left, [['b', 'c']])
})
