import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Bounds, LayerStyle, ValueColor } from '../../../shared/viewer.ts'

type Collection = { type: 'FeatureCollection'; features: { properties: Record<string, unknown> }[]; crs?: { properties?: { name?: unknown } } }

const base = 'https://flyght7.com/hondurasdronemap/data/'
const crs84 = 'urn:ogc:def:crs:OGC:1.3:CRS84'

const notice = `Esta aplicación no es operacional por el momento y es un proyecto de investigación en conjunto con el Departamento de Ciencias Aeronáuticas de la Universidad Nacional Autónoma de Honduras (UNAH).

La información oficial es la contenida en la Circular de Obligatorio Cumplimiento (COC) emitida por la Agencia Hondureña de Aeronáutica Civil (AHAC).

Asegúrese de cumplir con todos los requisitos de ley.`

const airport = { color: '#ff3140', fillOpacity: 1, outline: 'none', icon: 'plane' } satisfies LayerStyle
const radii: ValueColor[] = [
  { value: '1', color: '#ad0000', label: 'Radio de 1 km' },
  { value: '3', color: '#00a2ff', label: 'Radio de 3 km' },
  { value: '5', color: '#ff00e2', label: 'Radio de 5 km' },
]

interface Source {
  id: string
  name: string
  file: string
  /** Huella del archivo inventariado el 18 de diciembre de 2026. */
  sha256: string
  visible: boolean
  style: LayerStyle
}

/** En el orden del selector original. Las dos capas MOD empiezan apagadas, como allí. */
export const hondurasLayers: Source[] = [
  {
    id: 'mod-aeropuertos', name: 'MOD Aeropuertos y Helipuertos', file: 'airportsMOD.geojson', visible: false,
    sha256: '0d56e5dcfbd9a3b69a0e9e75f7624cbff910e2800144edaa66f497a7a3e0a162', style: airport,
  }, {
    id: 'mod-areas', name: 'MOD Áreas alrededor de Aeropuertos y Helipuertos', file: 'areas_airportsMOD.geojson', visible: false,
    sha256: '34c1775d5ebbb5b3e505681b7d4dc37882c4b9a42718f67d02996d2db513940e',
    style: { color: '#9cd866', fillOpacity: 0.2, outline: 'dashed', by: { field: 'radio_km', colors: radii } },
  }, {
    id: 'aip-aeropuertos', name: 'AIP Aeropuertos y Helipuertos', file: 'airports.geojson', visible: true,
    sha256: 'ebc5e071dda0b0d47c25417aed8c3f38e85223f4b79d9d5a62edd2b6508efea0', style: airport,
  }, {
    id: 'aip-areas', name: 'AIP Áreas alrededor de Aeropuertos y Helipuertos', file: 'areas_airports.geojson', visible: true,
    sha256: '031ef2125b44f5d03f9c3fee2ccbad85b65009783eeeaba0f5fa5984cc7895f6',
    style: { color: '#000000', fillOpacity: 0.2, outline: 'dashed', by: { field: 'buffer_rad', colors: radii } },
  }, {
    id: 'zprd', name: 'Zonas Prohibidas, Restringidas y Peligrosas', file: 'zprd.geojson', visible: true,
    sha256: '7a539c5232fe7cf6d48f781a01ec426c0ad083559badd5c200853e1eb56dedf5',
    style: {
      color: '#000000', fillOpacity: 0.2, outline: 'solid',
      by: { field: 'type_area', colors: [
        { value: 'P', color: '#e81d1a', label: 'Prohibida' },
        { value: 'R', color: '#ff4300', label: 'Restringida' },
        { value: 'D', color: '#ffbb00', label: 'Peligrosa' },
      ] },
    },
  }, {
    id: 'areas-protegidas', name: 'Áreas Protegidas', file: 'areas_protegidas.geojson', visible: true,
    sha256: 'dd18b99791e42958f5905023f7e0ebd790527ad40831786d102870dbbc5ec639',
    style: { color: '#41ff00', fillOpacity: 0.2, outline: 'solid' },
  }, {
    id: 'hidroelectricas', name: 'Centrales Hidroeléctricas', file: 'hidroelectrica.geojson', visible: true,
    sha256: 'f4e67885c8d5cde905744fd793353c8839226dd8866522aa84464a560e1a1854',
    style: { color: '#00a2ff', fillOpacity: 1, outline: 'none', icon: 'water' },
  }, {
    id: 'termica', name: 'Energía Térmica', file: 'termicas.geojson', visible: true,
    sha256: '439ac9d42d9d1c09f1b5884fad535a1f59dff40f150980230b27871079e4703f',
    style: { color: '#3b407a', fillOpacity: 1, outline: 'none', icon: 'plant' },
  }, {
    id: 'eolica', name: 'Energía Eólica', file: 'eolica.geojson', visible: true,
    sha256: 'fd735413d4c1dc0fa0710e4c9f292ccb74e5bfd1472f5855c757a501556f55df',
    style: { color: '#88b337', fillOpacity: 1, outline: 'none', icon: 'wind' },
  },
]

export const honduras = {
  slug: 'honduras-drone-map',
  name: 'Honduras Drone Map',
  notice,
  // Lo que muestra el original al abrir (centro 15,292 y −86,291, zoom 8) en un mapa de 1400 × 850 px.
  bounds: [-90.136, 13.029, -82.446, 17.531] as Bounds,
}

/** Lee un archivo del mapa original y avisa si ya no es el inventariado. */
export async function readSource(file: string, directory?: string): Promise<Buffer> {
  let original: Buffer
  if (directory) {
    original = await readFile(join(directory, file))
  } else {
    const res = await fetch(base + file, { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`No se pudo descargar ${file}: ${res.status}.`)
    original = Buffer.from(await res.arrayBuffer())
  }
  const { crs }: Collection = JSON.parse(original.toString('utf8'))
  if (crs?.properties?.name !== crs84) throw new Error(`El CRS de ${file} ya no es el CRS84 inventariado.`)
  const expected = hondurasLayers.find((layer) => layer.file === file)?.sha256
  if (createHash('sha256').update(original).digest('hex') !== expected) {
    console.warn(`Aviso: ${file} cambió desde el inventario del 18 de diciembre de 2026. Revisa planes/05-piloto-y-demo.md.`)
  }
  return original
}

/** El área y el marcador de Santa Rosa, con las coordenadas exactas de la fuente. */
export function santaRosa(areas: Buffer, airports: Buffer) {
  function find(original: Buffer) {
    const { features }: Collection = JSON.parse(original.toString('utf8'))
    const matches = features.filter(({ properties }) =>
      properties.gid === 131 && properties.AirportNam === 'SANTA ROSA' && properties.buffer_rad === '3')
    if (matches.length !== 1) throw new Error('Se esperaba un solo elemento de Santa Rosa en la fuente.')
    return { type: 'FeatureCollection', features: matches }
  }
  return {
    slug: 'santa-rosa',
    name: 'Santa Rosa',
    notice,
    bounds: [-87.873, 15.425, -87.781, 15.512] as Bounds,
    layers: [
      { id: 'marcador', name: 'Santa Rosa', visible: true, style: airport, geojson: find(airports) },
      {
        id: 'area', name: 'Área de 3 km', visible: true, geojson: find(areas),
        style: { color: '#00a2ff', fillOpacity: 0.24, outline: 'dashed' } satisfies LayerStyle,
      },
    ],
  }
}
