import type { Position } from './map-types.ts'

/** A GeoJSON geometry. */
export interface Geometry {
  type: string
  coordinates?: unknown
  geometries?: readonly Geometry[]
}

export interface LabelPlace {
  position: Position
  /** On a marker. The label goes below it, not over it. */
  onMarker: boolean
}

type Line = readonly (readonly number[])[]

const partsOf = ({ type, coordinates, geometries = [] }: Geometry, kind: string): unknown[] =>
  type === kind ? [coordinates] : type === `Multi${kind}` ? coordinates as unknown[] : geometries.flatMap((part) => partsOf(part, kind))

const lengthOf = (line: Line) =>
  line.reduce((total, [x, y], index) => total + (index ? Math.hypot(x - line[index - 1][0], y - line[index - 1][1]) : 0), 0)

const areaOf = (ring: Line) =>
  Math.abs(ring.reduce((total, [x, y], index) => total + (index ? ring[index - 1][0] * y - x * ring[index - 1][1] : 0), 0)) / 2

function largest<T>(parts: readonly T[], sizeOf: (part: T) => number): T {
  const sizes = parts.map(sizeOf)
  return parts[sizes.indexOf(sizes.reduce((most, size) => Math.max(most, size)))]
}

/** The point halfway along the line. */
function middleOf(line: Line): Position {
  let left = lengthOf(line) / 2
  for (let index = 1; index < line.length; index++) {
    const [[x, y], [nextX, nextY]] = [line[index - 1], line[index]]
    const step = Math.hypot(nextX - x, nextY - y)
    if (step > 0 && step >= left) return [x + (nextX - x) * left / step, y + (nextY - y) * left / step]
    left -= step
  }
  return [line[0][0], line[0][1]]
}

/** A point inside the polygon, even if it is curved or has holes: the middle of its widest stretch at half its height. */
function insideOf(rings: readonly Line[]): Position {
  const [bottom, top] = rings[0].reduce(([low, high], [, y]) => [Math.min(low, y), Math.max(high, y)], [Infinity, -Infinity])
  const height = (bottom + top) / 2
  const crossings = rings.flatMap((ring) => ring.flatMap(([x, y], index) => {
    const [fromX, fromY] = ring[index - 1] ?? [x, y]
    return fromY > height === y > height ? [] : [fromX + (x - fromX) * (height - fromY) / (y - fromY)]
  })).sort((a, b) => a - b)
  let best: Position | undefined
  let widest = 0
  for (let index = 1; index < crossings.length; index += 2) {
    const width = crossings[index] - crossings[index - 1]
    if (width > widest) [widest, best] = [width, [crossings[index - 1] + width / 2, height]]
  }
  return best ?? [rings[0][0][0], rings[0][0][1]]
}

/** Where the only label of a feature goes: on its point if it has one, or on its largest area or its longest line. */
export function labelPlace(geometry: Geometry | null): LabelPlace | null {
  if (!geometry) return null
  const [point] = partsOf(geometry, 'Point') as number[][]
  if (point) return { position: [point[0], point[1]], onMarker: true }
  const polygons = partsOf(geometry, 'Polygon') as Line[][]
  if (polygons.length) return { position: insideOf(largest(polygons, ([outer]) => areaOf(outer))), onMarker: false }
  const lines = partsOf(geometry, 'LineString') as Line[]
  return lines.length ? { position: middleOf(largest(lines, lengthOf)), onMarker: false } : null
}
