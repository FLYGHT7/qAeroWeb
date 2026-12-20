import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Bounds, LayerStyle, ValueColor } from '../../../shared/viewer.ts'

type Collection = { type: 'FeatureCollection'; features: { properties: Record<string, unknown> }[]; crs?: { properties?: { name?: unknown } } }

const base = 'https://flyght7.com/hondurasdronemap/data/'
const crs84 = 'urn:ogc:def:crs:OGC:1.3:CRS84'

const notice = `This application is not operational at this time. It is a research project carried out with the Department of Aeronautical Sciences of the National Autonomous University of Honduras (UNAH).

The official information is the one in the Mandatory Compliance Circular (Circular de Obligatorio Cumplimiento, COC) issued by the Honduran Civil Aviation Agency (AHAC).

Make sure you meet all legal requirements.`

const airport = { color: '#ff3140', fillOpacity: 1, outline: 'none', icon: 'plane' } satisfies LayerStyle
const radii: ValueColor[] = [
  { value: '1', color: '#ad0000', label: '1 km radius' },
  { value: '3', color: '#00a2ff', label: '3 km radius' },
  { value: '5', color: '#ff00e2', label: '5 km radius' },
]

interface Source {
  id: string
  name: string
  file: string
  /** Hash of the file inventoried on December 18, 2026. */
  sha256: string
  visible: boolean
  style: LayerStyle
}

/** In the order of the original selector. Both MOD layers start hidden, as they do there. */
export const hondurasLayers: Source[] = [
  {
    id: 'mod-aeropuertos', name: 'MOD Airports and Heliports', file: 'airportsMOD.geojson', visible: false,
    sha256: '0d56e5dcfbd9a3b69a0e9e75f7624cbff910e2800144edaa66f497a7a3e0a162', style: airport,
  }, {
    id: 'mod-areas', name: 'MOD Areas around Airports and Heliports', file: 'areas_airportsMOD.geojson', visible: false,
    sha256: '34c1775d5ebbb5b3e505681b7d4dc37882c4b9a42718f67d02996d2db513940e',
    style: { color: '#9cd866', fillOpacity: 0.2, outline: 'dashed', by: { field: 'radio_km', colors: radii } },
  }, {
    id: 'aip-aeropuertos', name: 'AIP Airports and Heliports', file: 'airports.geojson', visible: true,
    sha256: 'ebc5e071dda0b0d47c25417aed8c3f38e85223f4b79d9d5a62edd2b6508efea0', style: airport,
  }, {
    id: 'aip-areas', name: 'AIP Areas around Airports and Heliports', file: 'areas_airports.geojson', visible: true,
    sha256: '031ef2125b44f5d03f9c3fee2ccbad85b65009783eeeaba0f5fa5984cc7895f6',
    style: { color: '#000000', fillOpacity: 0.2, outline: 'dashed', by: { field: 'buffer_rad', colors: radii } },
  }, {
    id: 'zprd', name: 'Prohibited, Restricted and Danger Areas', file: 'zprd.geojson', visible: true,
    sha256: '7a539c5232fe7cf6d48f781a01ec426c0ad083559badd5c200853e1eb56dedf5',
    style: {
      color: '#000000', fillOpacity: 0.2, outline: 'solid',
      by: { field: 'type_area', colors: [
        { value: 'P', color: '#e81d1a', label: 'Prohibited' },
        { value: 'R', color: '#ff4300', label: 'Restricted' },
        { value: 'D', color: '#ffbb00', label: 'Danger' },
      ] },
    },
  }, {
    id: 'areas-protegidas', name: 'Protected Areas', file: 'areas_protegidas.geojson', visible: true,
    sha256: 'dd18b99791e42958f5905023f7e0ebd790527ad40831786d102870dbbc5ec639',
    style: { color: '#41ff00', fillOpacity: 0.2, outline: 'solid' },
  }, {
    id: 'hidroelectricas', name: 'Hydroelectric Plants', file: 'hidroelectrica.geojson', visible: true,
    sha256: 'f4e67885c8d5cde905744fd793353c8839226dd8866522aa84464a560e1a1854',
    style: { color: '#00a2ff', fillOpacity: 1, outline: 'none', icon: 'water' },
  }, {
    id: 'termica', name: 'Thermal Power', file: 'termicas.geojson', visible: true,
    sha256: '439ac9d42d9d1c09f1b5884fad535a1f59dff40f150980230b27871079e4703f',
    style: { color: '#3b407a', fillOpacity: 1, outline: 'none', icon: 'plant' },
  }, {
    id: 'eolica', name: 'Wind Power', file: 'eolica.geojson', visible: true,
    sha256: 'fd735413d4c1dc0fa0710e4c9f292ccb74e5bfd1472f5855c757a501556f55df',
    style: { color: '#88b337', fillOpacity: 1, outline: 'none', icon: 'wind' },
  },
]

export const honduras = {
  slug: 'honduras-drone-map',
  name: 'Honduras Drone Map',
  notice,
  // What the original shows on opening (center 15.292, −86.291, zoom 8) on a 1400 × 850 px map.
  bounds: [-90.136, 13.029, -82.446, 17.531] as Bounds,
}

/** Reads a file from the original map and warns if it is no longer the inventoried one. */
export async function readSource(file: string, directory?: string): Promise<Buffer> {
  let original: Buffer
  if (directory) {
    original = await readFile(join(directory, file))
  } else {
    const res = await fetch(base + file, { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`${file} could not be downloaded: ${res.status}.`)
    original = Buffer.from(await res.arrayBuffer())
  }
  const { crs }: Collection = JSON.parse(original.toString('utf8'))
  if (crs?.properties?.name !== crs84) throw new Error(`The CRS of ${file} is no longer the inventoried CRS84.`)
  const expected = hondurasLayers.find((layer) => layer.file === file)?.sha256
  if (createHash('sha256').update(original).digest('hex') !== expected) {
    console.warn(`Warning: ${file} has changed since the inventory of December 18, 2026. See docs/05-pilot-and-demo.md.`)
  }
  return original
}

/** The Santa Rosa area and marker, with the exact coordinates of the source. */
export function santaRosa(areas: Buffer, airports: Buffer) {
  function find(original: Buffer) {
    const { features }: Collection = JSON.parse(original.toString('utf8'))
    const matches = features.filter(({ properties }) =>
      properties.gid === 131 && properties.AirportNam === 'SANTA ROSA' && properties.buffer_rad === '3')
    if (matches.length !== 1) throw new Error('Expected exactly one Santa Rosa feature in the source.')
    return { type: 'FeatureCollection', features: matches }
  }
  return {
    slug: 'santa-rosa',
    name: 'Santa Rosa',
    notice,
    bounds: [-87.873, 15.425, -87.781, 15.512] as Bounds,
    layers: [
      { id: 'marker', name: 'Santa Rosa', visible: true, style: airport, geojson: find(airports) },
      {
        id: 'area', name: '3 km area', visible: true, geojson: find(areas),
        style: { color: '#00a2ff', fillOpacity: 0.24, outline: 'dashed' } satisfies LayerStyle,
      },
    ],
  }
}
