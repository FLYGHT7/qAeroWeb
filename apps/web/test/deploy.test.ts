import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { securityHeaders } from '../security-headers.ts'

test('Nginx sends the same security headers as the preview', () => {
  const config = readFileSync(new URL('../../../deploy/visor.nginx.conf', import.meta.url), 'utf8')
  const sent = Object.fromEntries([...config.matchAll(/^ {4}add_header (\S+) "(.*)" always;$/gm)].map(([, name, value]) => [name, value]))
  assert.deepEqual(sent, { ...securityHeaders, 'Strict-Transport-Security': 'max-age=31536000' })
  // Uno dentro de un location anularía todos los demás.
  assert.equal(config.match(/add_header/g)!.length, Object.keys(sent).length + 1)
})
