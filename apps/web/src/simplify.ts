export interface Point { x: number; y: number; z: number }

function distanceSquared(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z
  const length = dx * dx + dy * dy + dz * dz
  const along = length === 0 ? 0
    : ((point.x - start.x) * dx + (point.y - start.y) * dy + (point.z - start.z) * dz) / length
  const t = Math.max(0, Math.min(1, along))
  return (point.x - start.x - t * dx) ** 2 + (point.y - start.y - t * dy) ** 2 + (point.z - start.z - t * dz) ** 2
}

/** Removes the points that stray from the line by less than the tolerance (Douglas-Peucker). */
export function simplify<T extends Point>(points: readonly T[], tolerance: number): T[] {
  if (points.length < 3) return [...points]
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const pending: [number, number][] = [[0, points.length - 1]]
  for (let range = pending.pop(); range; range = pending.pop()) {
    const [first, last] = range
    let farthest = -1
    let distance = tolerance ** 2
    for (let index = first + 1; index < last; index++) {
      const candidate = distanceSquared(points[index], points[first], points[last])
      if (candidate > distance) [farthest, distance] = [index, candidate]
    }
    if (farthest < 0) continue
    keep[farthest] = 1
    pending.push([first, farthest], [farthest, last])
  }
  return points.filter((_, index) => keep[index])
}
