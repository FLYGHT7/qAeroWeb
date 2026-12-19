import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { LayerSummary, ViewerProject } from '../../../shared/viewer.ts'
import { createPool } from './db.ts'

type Feature = { geometry: { type: string } }
type Collection = { type: 'FeatureCollection'; features: Feature[] }
type SeedLayer = LayerSummary & { geojson: Collection }
type SeedProject = Omit<ViewerProject, 'layers' | 'access'> & { layers: SeedLayer[] }

const blue = { color: '#00a2ff', fillOpacity: 0.24, dashed: true }
const red = { color: '#f04452', fillOpacity: 1 }
const pilotFlag = process.argv[2]
if (pilotFlag && pilotFlag !== '--pilot') throw new Error('Argumento desconocido. Usa --pilot [directorio de fuentes].')

const sample: Collection = JSON.parse(await readFile(new URL('../../../muestras/demo.geojson', import.meta.url), 'utf8'))
const projects: SeedProject[] = [{
  slug: 'demo',
  name: 'Muestra ficticia',
  bounds: [-86.34, 15.25, -86.25, 15.33],
  layers: [
    { id: 'area', name: 'Área ficticia', visible: true, style: blue, geojson: { ...sample, features: sample.features.filter(({ geometry }) => geometry.type === 'Polygon') } },
    { id: 'marcador', name: 'Punto ficticio', visible: true, style: red, geojson: { ...sample, features: sample.features.filter(({ geometry }) => geometry.type === 'Point') } },
  ],
}]

if (pilotFlag === '--pilot') {
  const script = fileURLToPath(new URL('../../../scripts/prepare-pilot.py', import.meta.url))
  const directory = process.argv[3]
  const { stdout, stderr } = await promisify(execFile)('python3', directory ? [script, directory] : [script], {
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120_000,
  })
  process.stderr.write(stderr)
  const { area, marker, protectedAreas }: Record<string, Collection> = JSON.parse(stdout)
  projects.push({
    slug: 'santa-rosa',
    name: 'Santa Rosa',
    bounds: [-87.873, 15.425, -87.781, 15.512],
    layers: [
      { id: 'area', name: 'Área de 3 km', visible: true, style: blue, geojson: area },
      { id: 'marcador', name: 'Santa Rosa', visible: true, style: red, geojson: marker },
    ],
  }, {
    slug: 'prueba-carga',
    name: 'Prueba de carga',
    bounds: [-89.45, 12.95, -82.8, 17.3],
    layers: [{
      id: 'areas-protegidas',
      name: 'Áreas Protegidas',
      visible: false,
      style: { color: '#41ff00', fillOpacity: 0.2 },
      geojson: protectedAreas,
    }],
  })
}

const added: string[] = []
const pool = createPool()
try {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    for (const project of projects) {
      // Un proyecto que ya existe se deja intacto: pudo cambiarse desde el visor.
      const { rowCount } = await client.query(
        'INSERT INTO projects (slug, name, bounds) VALUES ($1, $2, $3) ON CONFLICT (slug) DO NOTHING',
        [project.slug, project.name, project.bounds],
      )
      if (!rowCount) continue
      added.push(project.name)
      for (const [position, layer] of project.layers.entries()) {
        await client.query(
          `INSERT INTO layers (project_slug, id, name, position, visible, style, geojson)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [project.slug, layer.id, layer.name, position, layer.visible, layer.style, layer.geojson],
        )
      }
    }
    await client.query('COMMIT')
    console.log(added.length ? `Muestras añadidas: ${added.join(', ')}.` : 'Las muestras ya estaban cargadas.')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
} finally {
  await pool.end()
}
