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

/**
 * The order with the `chosen` layers in the group `to`, after the ones it had. A new group goes where the first of them was,
 * and those that leave a group (`null`) go after it.
 */
export function regrouped(layers: readonly LayerSummary[], groups: readonly LayerGroup[], chosen: ReadonlySet<string>, to: string | null | 'new'): LayerSummary[] {
  const goes = ({ id, group }: LayerSummary) => chosen.has(id) && (to === 'new' || group !== to)
  const going = layers.filter(goes)
  return blocksOf(layers, groups).flatMap((block) => {
    const rest = block.layers.filter((layer) => !goes(layer))
    if (to === null) return [...rest, ...block.layers.filter(goes)]
    const here = to === 'new' ? block.layers.includes(going[0]) : block.group?.id === to
    return !here ? rest : to === 'new' ? [...going, ...rest] : [...rest, ...going]
  })
}

/** A copy with one entry a place earlier or later. */
export function moved<T>(entries: readonly T[], index: number, step: -1 | 1): T[] {
  const next = [...entries]
  const [entry] = next.splice(index, 1)
  next.splice(index + step, 0, entry)
  return next
}
