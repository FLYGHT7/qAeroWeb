import type { LayerSummary } from '../../../shared/viewer.ts'
import type { Block } from './layer-groups.ts'

/** What is dragged: a layer or a whole group. */
export interface Dragged { kind: 'layer' | 'group'; id: string }

/** Beside an entry of the list or, in a group, before its first layer. */
export interface Drop extends Dragged { edge: 'before' | 'after' | 'into' }

/** An entry of the list as it is on screen. The one of a group is only its title. */
export interface Row extends Dragged { top: number; bottom: number }

/** The place for what is dragged at the height `y`. `rows` go from top to bottom, without the layers of the folded groups. */
export function dropAt(rows: readonly Row[], blocks: readonly Block[], dragged: Dragged, y: number): Drop | null {
  const blockOf = (id: string) => blocks.find(({ layers }) => layers.some((layer) => layer.id === id))
  // A group does not go inside another: it jumps over the whole one.
  const entries = dragged.kind === 'layer' ? rows : blocks.flatMap(({ group, layers }): Row[] => {
    const own = rows.filter(({ kind, id }) => kind === 'group' ? id === group?.id : layers.some((layer) => layer.id === id))
    return own.length ? [{ ...own[0], bottom: own[own.length - 1].bottom }] : []
  })
  const last = entries.at(-1)
  if (!last) return null
  const { kind, id, top, bottom } = entries.find((entry) => y < entry.bottom) ?? last
  if (y > bottom) {
    // Below the list, out of any group.
    const group = dragged.kind === 'layer' && kind === 'layer' ? blockOf(id)?.group : null
    return group ? { kind: 'group', id: group.id, edge: 'after' } : { kind, id, edge: 'after' }
  }
  const before = y < (top + bottom) / 2
  return { kind, id, edge: before ? 'before' : dragged.kind === 'layer' && kind === 'group' ? 'into' : 'after' }
}

/** The order after dropping, and the group where a layer ends up. Null if everything stays as it was. */
export function dropped(blocks: readonly Block[], { kind, id }: Dragged, drop: Drop): { layers: LayerSummary[]; to: string | null } | null {
  const before = blocks.flatMap(({ layers }) => layers)
  const moving = kind === 'group' ? blocks.find(({ group }) => group?.id === id)?.layers ?? [] : before.filter((layer) => layer.id === id)
  const beside = drop.kind === 'group' ? blocks.find(({ group }) => group?.id === drop.id)?.layers ?? [] : before.filter((layer) => layer.id === drop.id)
  if (!moving.length || !beside.length) return null
  const from = moving[0].group
  const to = kind === 'group' ? from : drop.kind === 'layer' ? beside[0].group : drop.edge === 'into' ? drop.id : null

  // Another layer marks the place, because the one beside may be the one that moves.
  const edge = drop.edge === 'after' ? before.indexOf(beside[beside.length - 1]) + 1 : before.indexOf(beside[0])
  const stays = (layer: LayerSummary) => !moving.includes(layer)
  const layers = [...before.slice(0, edge).filter(stays), ...moving, ...before.slice(edge).filter(stays)]
  return to === from && layers.every((layer, index) => layer === before[index]) ? null : { layers, to }
}
