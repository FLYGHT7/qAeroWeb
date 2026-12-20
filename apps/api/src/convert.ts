import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { Bounds } from '../../../shared/viewer.ts'
import { HttpError } from './http.ts'
import type { Message } from './messages.ts'

export type ImportFormat = 'kml' | 'shapefile' | 'geojson'

export interface ConvertedLayer {
  name: string
  color: string | null
  features: number
  repaired: number
  skipped: number
  bounds: Bounds
  geojson: string
}

export interface Conversion {
  crs: string
  warnings: Message[]
  layers: ConvertedLayer[]
}

type Output = { error: Message; needsEpsg: boolean } |
  (Omit<Conversion, 'layers'> & { layers: (Omit<ConvertedLayer, 'geojson'> & { file: string })[] })

const script = fileURLToPath(new URL('./convert.py', import.meta.url))
const seconds = 60
const maximumWaiting = 4
let waiting = 0
let last: Promise<unknown> = Promise.resolve()

/** Converts one at a time, to keep the server's memory bounded. */
export async function convert(format: ImportFormat, name: string, original: Buffer, epsg?: number): Promise<Conversion> {
  if (waiting >= maximumWaiting) throw new HttpError(503, 'Other imports are in progress. Try again in a minute.')
  waiting++
  const turn = last.then(() => run(format, name, original, epsg))
  last = turn.catch(() => {})
  try {
    return await turn
  } finally {
    waiting--
  }
}

async function run(format: ImportFormat, name: string, original: Buffer, epsg?: number): Promise<Conversion> {
  const folder = await mkdtemp(join(tmpdir(), 'viewer-import-'))
  try {
    const input = join(folder, 'original')
    await writeFile(input, original)
    const output = await runPython([format, input, name, folder, ...(epsg ? [String(epsg)] : [])])
    if ('error' in output) throw new HttpError(422, output.error, { needsEpsg: output.needsEpsg })
    const layers = []
    for (const { file, ...layer } of output.layers) {
      layers.push({ ...layer, geojson: await readFile(join(folder, file), 'utf8') })
    }
    return { crs: output.crs, warnings: output.warnings, layers }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function runPython(args: string[]): Promise<Output> {
  // The process reads files from other people: it gets no server credentials and does not use the network.
  const { PATH, GDAL_DATA, PROJ_DATA } = process.env
  try {
    const { stdout } = await promisify(execFile)('python3', ['-I', script, ...args], {
      env: { PATH, ...(GDAL_DATA && { GDAL_DATA }), ...(PROJ_DATA && { PROJ_DATA }), LANG: 'C.UTF-8', PROJ_NETWORK: 'OFF' },
      timeout: seconds * 1000,
      killSignal: 'SIGKILL',
      maxBuffer: 4 * 1024 * 1024,
    })
    return JSON.parse(stdout)
  } catch (error) {
    const { killed, code, stderr } = error as { killed?: boolean; code?: unknown; stderr?: string }
    if (killed) throw new HttpError(422, {
      key: 'The conversion took more than {seconds} seconds. Simplify or split the layer.', params: { seconds },
    })
    console.error('Converting an import failed.', stderr || error)
    if (code === 'ENOENT' || code === 3) throw new HttpError(503, 'The server does not have GDAL for Python. Let its administrator know.')
    throw new HttpError(422, 'The file could not be read. Check that it opens in another program and upload it again.')
  }
}
