import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Checks what is about to be published: no foreign tokens, no private .env values and no source maps.
const folder = join(import.meta.dirname, '../apps/web/dist')
const own = process.env.VITE_CESIUM_ION_TOKEN
const secrets = Object.entries(process.env)
  .filter(([name, value]) => /^(VIEWER_(?!.*PORT)|DATABASE_URL)/.test(name) && value && value.length >= 6)
const problems: string[] = []

for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const path = join(entry.parentPath, entry.name)
  const name = path.slice(folder.length + 1)
  if (/\.map$|^\.env/.test(entry.name)) problems.push(`${name} must not be published`)
  const content = readFileSync(path, 'latin1')
  for (const [token] of content.matchAll(/eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+/g)) {
    if (token !== own) problems.push(`${name} contains a foreign token`)
  }
  for (const [variable, value] of secrets) {
    if (value && content.includes(Buffer.from(value).toString('latin1'))) problems.push(`${name} contains the value of ${variable}`)
  }
}
if (problems.length) {
  console.error(`The build cannot be published:\n- ${[...new Set(problems)].join('\n- ')}`)
  process.exit(1)
}
console.log('Build checked: no foreign tokens, private values or source maps.')
