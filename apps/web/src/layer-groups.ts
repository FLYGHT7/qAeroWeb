import type { LayerGroup, LayerSummary } from '../../../shared/viewer.ts'

/** A group with its layers, or a single layer without a group. */
export interface Block {
  group: LayerGroup | null
  layers: LayerSummary[]
}

/** The layers of a group are always next to each other, so the list keeps the order in which they are drawn. */
export function blocksOf(layers: readonly LayerSummary[], groups: readonly LayerGroup[]): Block[] {
  const blocks: Block[] = []
  for (const layer of layers) {
    const group = groups.find(({ id }) => id === layer.group) ?? null
    const last = blocks.at(-1)
    if (group && last?.group === group) last.layers.push(layer)
    else blocks.push({ group, layers: [layer] })
  }
  return blocks
}

/** A copy with one entry a place earlier or later. */
export function moved<T>(entries: readonly T[], index: number, step: -1 | 1): T[] {
  const next = [...entries]
  const [entry] = next.splice(index, 1)
  next.splice(index + step, 0, entry)
  return next
}
