import { readFile } from 'node:fs/promises'
import type pg from 'pg'
import type { Bounds, LayerStyle } from '../../../shared/viewer.ts'
import { convert } from './convert.ts'
import { createPool, inTransaction } from './db.ts'
import { translate } from './messages.ts'
import type { Message } from './messages.ts'
import { honduras, hondurasLayers, readSource, santaRosa } from './pilot.ts'

interface SeedLayer {
  id: string
  name: string
  visible: boolean
  style: LayerStyle
  geojson: object | string
  /** Archivo del que sale la capa, para conservarlo como en una importación. */
  source?: { file: string; crs: string; warnings: Message[]; original: Buffer }
}
interface SeedProject { slug: string; name: string; notice?: string; public?: boolean; bounds: Bounds; layers: SeedLayer[] }

const [flag, directory] = process.argv.slice(2)
if (flag && flag !== '--pilot') throw new Error('Argumento desconocido. Usa --pilot [directorio de fuentes].')

async function sample(): Promise<SeedProject> {
  const data: { features: { geometry: { type: string } }[] } =
    JSON.parse(await readFile(new URL('../../../muestras/demo.geojson', import.meta.url), 'utf8'))
  const only = (type: string) => ({ ...data, features: data.features.filter(({ geometry }) => geometry.type === type) })
  return {
    slug: 'demo',
    name: 'Muestra ficticia',
    bounds: [-86.34, 15.25, -86.25, 15.33],
    layers: [
      { id: 'area', name: 'Área ficticia', visible: true, style: { color: '#00a2ff', fillOpacity: 0.24, outline: 'dashed' }, geojson: only('Polygon') },
      { id: 'marcador', name: 'Punto ficticio', visible: true, style: { color: '#f04452', fillOpacity: 1, outline: 'none' }, geojson: only('Point') },
    ],
  }
}

async function pilot(): Promise<SeedProject[]> {
  const originals = new Map<string, Buffer>()
  const layers: SeedLayer[] = []
  for (const { id, name, file, visible, style } of hondurasLayers) {
    const original = await readSource(file, directory)
    originals.set(file, original)
    // El mismo conversor de las importaciones: repara las geometrías inválidas y dice cuántas.
    const { crs, warnings, layers: [converted] } = await convert('geojson', name, original)
    layers.push({ id, name, visible, style, geojson: converted.geojson, source: { file, crs, warnings, original } })
    console.log(`${name}: ${converted.features} elementos, ${converted.repaired} reparados, ${converted.skipped} omitidos.`)
  }
  return [
    { ...honduras, public: true, layers },
    { ...santaRosa(originals.get('areas_airports.geojson')!, originals.get('airports.geojson')!), public: true },
  ]
}

/** Un proyecto que ya existe se deja intacto: pudo cambiarse desde el visor. */
async function add(db: pg.PoolClient, project: SeedProject): Promise<boolean> {
  const { rowCount } = await db.query(
    'INSERT INTO projects (slug, name, bounds, notice, public) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (slug) DO NOTHING',
    [project.slug, project.name, project.bounds, project.notice ?? '', project.public ?? false],
  )
  if (!rowCount) return false
  for (const [position, { source, ...layer }] of project.layers.entries()) {
    let importId: string | null = null
    if (source) {
      const { rows: [created] } = await db.query<{ id: string }>(
        `INSERT INTO imports (project_slug, file_name, format, source_crs, warnings, original)
         VALUES ($1, $2, 'geojson', $3, $4, $5) RETURNING id`,
        [project.slug, source.file, source.crs, JSON.stringify(source.warnings.map((warning) => translate(warning, 'en'))), source.original],
      )
      importId = created.id
    }
    await db.query(
      `INSERT INTO layers (project_slug, id, name, position, visible, style, geojson, import_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [project.slug, layer.id, layer.name, position, layer.visible, layer.style, layer.geojson, importId],
    )
  }
  return true
}

const projects = [await sample(), ...(flag ? await pilot() : [])]
const pool = createPool()
try {
  const added = await inTransaction(pool, async (db) => {
    const names: string[] = []
    for (const project of projects) if (await add(db, project)) names.push(project.name)
    return names
  })
  console.log(added.length ? `Proyectos añadidos: ${added.join(', ')}.` : 'Los proyectos ya estaban cargados.')
} finally {
  await pool.end()
}
