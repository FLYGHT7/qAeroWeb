import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Revisa lo que se va a publicar: ni tokens ajenos, ni valores privados de .env, ni mapas de código.
const folder = join(import.meta.dirname, '../apps/web/dist')
const own = process.env.VITE_CESIUM_ION_TOKEN
const secrets = Object.entries(process.env)
  .filter(([name, value]) => /^(VIEWER_(?!.*PORT)|DATABASE_URL)/.test(name) && value && value.length >= 6)
const problems: string[] = []

for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const path = join(entry.parentPath, entry.name)
  const name = path.slice(folder.length + 1)
  if (/\.map$|^\.env/.test(entry.name)) problems.push(`${name} no debe publicarse`)
  const content = readFileSync(path, 'latin1')
  for (const [token] of content.matchAll(/eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+/g)) {
    if (token !== own) problems.push(`${name} contiene un token ajeno`)
  }
  for (const [variable, value] of secrets) {
    if (value && content.includes(Buffer.from(value).toString('latin1'))) problems.push(`${name} contiene el valor de ${variable}`)
  }
}
if (problems.length) {
  console.error(`La compilación no se puede publicar:\n- ${[...new Set(problems)].join('\n- ')}`)
  process.exit(1)
}
console.log('Compilación revisada: sin tokens ajenos, valores privados ni mapas de código.')
