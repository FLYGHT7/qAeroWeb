import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { chartIcons } from '../../../shared/viewer.ts'

test('each symbol for charts has its drawing, and there are no others', () => {
  const files = readdirSync(join(import.meta.dirname, '../src/chart-icons')).filter((name) => name.endsWith('.svg'))
  assert.deepEqual(files.sort(), chartIcons.map((icon) => `${icon}.svg`).sort())
})
