import { useDeferredValue, useEffect, useId, useRef, useState } from 'react'
import type { PointerEvent, ReactNode, RefObject } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, GripVertical, PanelLeft, PanelRight, Pencil, Table2, Tag } from 'lucide-react'
import type { LayerGroup, LayerStyle, LayerSummary, Regroup, ViewerProject } from '../../../shared/viewer.ts'
import { orderLayers } from './api.ts'
import { messageOf, Panel } from './forms.tsx'
import { GroupEditor, GroupLayers } from './GroupForms.tsx'
import { dropped } from './layer-drag.ts'
import type { Dragged, Drop } from './layer-drag.ts'
import { blocksOf, moved } from './layer-groups.ts'
import { ImportForm, LayerEditor } from './LayerForms.tsx'
import { LayerSymbol } from './LayerSymbol.tsx'
import type { Side } from './layers-side.ts'
import type { Feature, LayerReport, MapHandle } from './map-types.ts'
import { maximumResults } from './search.ts'
import type { search } from './search.ts'
import type { HiddenValues } from './symbology.ts'
import type { Imports } from './use-imports.ts'
import { useLayerDrag } from './use-layer-drag.ts'
import { formatNumber, t } from './language.ts'

const oneDecimal = (value: number) => formatNumber(value, { maximumFractionDigits: 1 })
const seconds = (ms: number) => `${oneDecimal(ms / 1000)} s`

/** The layer color or, if it depends on an attribute, a sample of the first ones. */
const sampleColors = ({ color, by }: LayerStyle) => by?.colors.slice(0, 3).map((entry) => entry.color) ?? [color]

function Legend({ slug, layer: { name, style, shapes }, others, hidden, onToggle }: {
  slug: string; layer: LayerSummary; others: boolean
  hidden: HiddenValues | undefined; onToggle: (field: string, value: string | null, checked: boolean) => void
}) {
  const { color, by } = style
  if (!by) return null
  const off = hidden?.field === by.field ? hidden.values : undefined
  /** `value` is `null` for the ones that are not in the list. */
  const entry = (value: string | null, swatch: string, text: string, icon = style.icon) => (
    <li key={value === null ? 'others' : `value:${value}`}>
      <label>
        <input type="checkbox" checked={!off?.has(value)} onChange={(event) => onToggle(by.field, value, event.currentTarget.checked)} />
        <LayerSymbol slug={slug} colors={[swatch]} style={{ ...style, icon }} shapes={shapes} /><span>{text}</span>
      </label>
    </li>
  )
  return (
    <div className="legend">
      {/* With custom texts, the attribute's technical name is not needed. */}
      {by.colors.some(({ label }) => !label) && <small>{by.field}</small>}
      <ul aria-label={t('Legend of {name}', { name })}>
        {by.colors.map((item) => entry(item.value, item.color, item.label ?? item.value, item.icon))}
        {others && entry(null, color, t('Other values'))}
      </ul>
    </div>
  )
}

/** What managing the layers needs. Only for whoever can edit the project. */
export interface LayerEditing {
  map: RefObject<MapHandle | null>
  onSaved: (project: ViewerProject) => void
  imports: Imports
  onOpacity: (layerId: string, opacity?: number) => void
}

/** How an entry of the list is dragged. The arrows do the same with the keyboard. */
interface Dragging { row: Dragged; onStart: (event: PointerEvent<HTMLElement>) => void; dragging: boolean; edge?: Drop['edge'] }

const Grip = ({ onStart }: Dragging) => (
  <span className="grip" aria-hidden title={t('Drag to move')} onPointerDown={onStart}><GripVertical size={14} /></span>
)

function LayerRow({ name, title, labels, edit, drag, choosing, removed, onRemove, saving, children }: {
  name: string; title: ReactNode; labels: ReactNode; edit?: { arrows: ReactNode; editor: ReactNode }; drag: Dragging; children: ReactNode
  /** While choosing layers to delete or group, there is only the title. */
  choosing: boolean
  /** It will be deleted on saving the project. */
  removed: boolean; onRemove: (remove: boolean) => void; saving: boolean
}) {
  // The editor is created the first time it opens, and closing it keeps what was not saved.
  const [open, setOpen] = useState<boolean>()
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  return (
    <li className={drag.dragging ? 'dragging' : undefined} data-row="layer" data-id={drag.row.id} data-drop={drag.edge}>
      <div className="layer-title">
        {edit && !choosing && !removed && <Grip {...drag} />}
        {removed && !choosing ? <s>{name}</s> : title}
        {!removed && !choosing && labels}
        {edit && !choosing && (removed ? (
          <button ref={button} type="button" className="restore-layer" aria-label={t('Undo deleting {name}', { name })} aria-describedby={`${id}-removed`}
            aria-disabled={saving} onClick={() => { if (!saving) onRemove(false) }}>{t('Undo')}</button>
        ) : (
          <button ref={button} type="button" className="edit-layer" aria-expanded={open === true} aria-controls={open === undefined ? undefined : id}
            aria-label={t('Edit {name}', { name })} title={t('Edit {name}', { name })} onClick={() => setOpen(!open)}>
            <ChevronDown aria-hidden size={16} />
          </button>
        ))}
        {!removed && !choosing && edit?.arrows}
      </div>
      {!choosing && (removed ? <small id={`${id}-removed`}>{t('It will be deleted for every account when you save. That cannot be undone.')}</small> : children)}
      {edit && open !== undefined && (
        <div id={id} hidden={!open || removed || choosing}>
          {edit.editor}
          <button type="button" className="delete-layer" onClick={() => {
            flushSync(() => onRemove(true))
            button.current?.focus()
          }}>{t('Delete layer')}</button>
        </div>
      )}
    </li>
  )
}

/** A group of layers that folds. `title` goes beside the button. */
function FoldingGroup({ name, folded, onFold, title, edit, drag, children }: {
  name: string; folded: boolean; onFold: (folded: boolean) => void; title: ReactNode; edit?: { arrows: ReactNode; editor: ReactNode }; drag: Dragging; children: ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <li className={drag.dragging ? 'layer-group dragging' : 'layer-group'} data-drop={drag.edge === 'after' ? 'after' : undefined}>
      <div className="group-title" data-row="group" data-id={drag.row.id} data-drop={drag.edge === 'after' ? undefined : drag.edge}>
        {edit && <Grip {...drag} />}
        <button type="button" className="fold" aria-expanded={!folded} aria-controls={id} aria-label={t('Layers of {name}', { name })}
          onClick={() => onFold(!folded)}><ChevronDown aria-hidden size={16} /></button>
        {title}
        {edit && (
          <button type="button" aria-expanded={open} aria-label={t('Edit group {name}', { name })} title={t('Edit group {name}', { name })} onClick={() => setOpen(!open)}>
            <Pencil aria-hidden size={14} />
          </button>
        )}
        {edit?.arrows}
      </div>
      {edit && open && edit.editor}
      <ul id={id} className="layer-list" hidden={folded}>{children}</ul>
    </li>
  )
}

/** The set with the group folded or not. */
function withFold(current: ReadonlySet<string>, id: string, folded: boolean): ReadonlySet<string> {
  const next = new Set(current)
  if (folded) next.add(id)
  else next.delete(id)
  return next
}

/** The place of an entry among the `total` ones it can change places with: those of its group or, without one, the whole list. */
interface Place { index: number; total: number; move: (step: -1 | 1) => void }

export function LayersPanel({ project, editing, enabled, reports, showMetrics, find, folded, onFold, onToggle, hidden, onToggleValue, unlabeled, onLabels, table, onTable, onFound, side, onSide, onClose, removed, onRemove, saving }: {
  project: ViewerProject; editing?: LayerEditing; enabled: ReadonlySet<string>; reports: Readonly<Record<string, LayerReport>>
  /** Load sizes and times, for measuring the viewer. */
  showMetrics: boolean
  find: (query: string) => ReturnType<typeof search>
  onFound: (feature: Feature) => void
  /** The ids of the folded groups. */
  folded: ReadonlySet<string>; onFold: (folded: ReadonlySet<string>) => void
  onToggle: (ids: readonly string[], checked: boolean) => void; onClose: () => void
  side: Side; onSide: (side: Side) => void
  /** The values turned off in the legend, by layer. */
  hidden: Readonly<Record<string, HiddenValues>>
  onToggleValue: (layerId: string, field: string, value: string | null, checked: boolean) => void
  /** The layers with their labels turned off on this screen. */
  unlabeled: ReadonlySet<string>; onLabels: (layerId: string, shown: boolean) => void
  /** The layer whose attribute table is open. */
  table: string | null; onTable: (layerId: string | null) => void
  /** The layers that will be deleted on saving the project. */
  removed: ReadonlySet<string>; onRemove: (layerId: string, remove: boolean) => void; saving: boolean
}) {
  const { slug, layers, icons } = project
  const blocks = blocksOf(layers, project.groups)
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query.trim())
  const { results, total } = find(deferred)
  const [order, setOrder] = useState<{ busy: boolean; error: boolean; text: string }>({ busy: false, error: false, text: '' })

  // One layer is deleted from its own settings.
  const canChoose = editing !== undefined && layers.length > 1
  const [task, setTask] = useState<'delete' | 'group' | null>(null)
  const choosing = canChoose ? task : null
  useEffect(() => { if (saving) setTask(null) }, [saving])
  /** The layers ticked to group them. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const groupButton = useRef<HTMLButtonElement>(null)
  const chosen = new Set(layers.filter(({ id }) => ticked.has(id) && !removed.has(id)).map(({ id }) => id))
  const tick = (ids: readonly string[], checked: boolean) =>
    setTicked((current) => new Set(checked ? [...current, ...ids] : [...current].filter((id) => !ids.includes(id))))

  /** Saves the order and, with `group`, the layers that change group. `textOf` says what happened. */
  async function arrange(next: readonly LayerSummary[], textOf: (project: ViewerProject) => string, group?: Regroup) {
    if (!editing || order.busy) return
    setOrder({ busy: true, error: false, text: '' })
    try {
      const saved = await orderLayers(slug, next.map(({ id }) => id), group)
      editing.onSaved(saved)
      setOrder({ busy: false, error: false, text: textOf(saved) })
    } catch (error) {
      setOrder({ busy: false, error: true, text: messageOf(error) })
    }
  }

  /** `next` is the new order, with `name` in the place `position` of `total`. */
  const reorder = (next: readonly LayerSummary[], name: string, position: number, total: number) =>
    arrange(next, () => t('{name}: position {position} of {total}.', { name, position, total }))

  /** Moving its last layer takes a group away. */
  const goneText = (next: ViewerProject) => project.groups.filter(({ id }) => !next.groups.some((group) => group.id === id))
    .map(({ name }) => t('The group {name} is gone: it has no layers left.', { name }))

  function grouped(next: ViewerProject) {
    flushSync(() => {
      setTask(null)
      setOrder({ busy: false, error: false, text: [t('Group saved.'), ...goneText(next)].join(' ') })
      editing?.onSaved(next)
    })
    groupButton.current?.focus()
  }

  const ungroup = ({ name }: LayerGroup, members: readonly LayerSummary[]) => arrange(layers, () => {
    // The button goes away with the group.
    document.getElementById('layers')?.focus({ preventScroll: true })
    return t('{name}: its layers have no group now.', { name })
  }, { layers: members.map(({ id }) => id), to: null })

  const { list, start, marks } = useLayerDrag(blocks, async (dragged, drop) => {
    const result = dropped(blocks, dragged, drop)
    if (!result) return
    const { id, kind } = dragged
    const changes = kind === 'layer' && layers.find((layer) => layer.id === id)?.group !== result.to
    await arrange(result.layers, (next) => {
      const after = blocksOf(next.layers, next.groups)
      const index = after.findIndex(({ group, layers: members }) => kind === 'group' ? group?.id === id : members.some((layer) => layer.id === id))
      const { group, layers: members } = after[index]
      const place = members.findIndex((layer) => layer.id === id)
      const name = kind === 'group' || !group ? group?.name ?? members[0].name : members[place].name
      return [
        kind === 'layer' && group ? t('{name}, in {group}: position {position} of {total}.', { name, group: group.name, position: place + 1, total: members.length })
          : t('{name}: position {position} of {total}.', { name, position: index + 1, total: after.length }),
        ...goneText(next),
      ].join(' ')
    }, changes ? { layers: [id], to: result.to } : undefined)
  })
  const dragOf = (row: Dragged): Dragging => ({ row, onStart: (event) => { if (!order.busy) start(event, row) }, ...marks(row) })

  /** aria-disabled keeps the keyboard focus on reaching either end. */
  const arrows = (up: string, down: string, { index, total, move }: Place) => (
    <>
      <button type="button" aria-label={up} aria-disabled={index === 0} onClick={() => index > 0 && move(-1)}>↑</button>
      <button type="button" aria-label={down} aria-disabled={index === total - 1} onClick={() => index < total - 1 && move(1)}>↓</button>
    </>
  )

  function row(layer: LayerSummary, place: Place) {
    const { name } = layer
    const report = reports[layer.id]
    const visible = enabled.has(layer.id)
    const deleting = removed.has(layer.id)
    return (
      <LayerRow key={layer.id} name={name} drag={dragOf({ kind: 'layer', id: layer.id })} choosing={choosing !== null} removed={deleting} onRemove={(remove) => onRemove(layer.id, remove)} saving={saving} title={
        <label>
          {choosing === 'group' ? (
            <input key="group" type="checkbox" aria-label={t('Choose {name}', { name })} disabled={deleting} checked={chosen.has(layer.id)} onChange={(event) => tick([layer.id], event.currentTarget.checked)} />
          ) : choosing ? (
            <input key="delete" type="checkbox" aria-label={t('Delete {name}', { name })} checked={deleting} onChange={(event) => onRemove(layer.id, event.currentTarget.checked)} />
          ) : (
            <input key="show" type="checkbox" checked={visible} onChange={(event) => onToggle([layer.id], event.currentTarget.checked)} />
          )}
          <LayerSymbol slug={slug} colors={sampleColors(layer.style)} style={layer.style} shapes={layer.shapes} />
          <span>{choosing && deleting ? <s>{name}</s> : name}</span>
        </label>
      } labels={visible && (
        <>
          {layer.style.label && (
            <button type="button" aria-pressed={!unlabeled.has(layer.id)} aria-label={t('Show the labels of {name}', { name })} title={t('Show the labels of {name}', { name })}
              onClick={() => onLabels(layer.id, unlabeled.has(layer.id))}><Tag aria-hidden size={14} /></button>
          )}
          {layer.table && (
            <button type="button" id={`table-of-${layer.id}`} aria-pressed={table === layer.id} aria-label={t('Attribute table of {name}', { name })} title={t('Attribute table of {name}', { name })}
              onClick={() => onTable(table === layer.id ? null : layer.id)}><Table2 aria-hidden size={14} /></button>
          )}
        </>
      )} edit={editing && {
        arrows: arrows(t('Move {name} up', { name }), t('Move {name} down', { name }), place),
        editor: (
          <LayerEditor slug={slug} icons={icons} layer={layer} onOpacity={editing.onOpacity} onSaved={(next) => {
            setOrder({ busy: false, error: false, text: '' })
            editing.onSaved(next)
          }} />
        ),
      }}>
        {visible && <Legend slug={slug} layer={layer} others={report?.state === 'ready' && report.hasOthers}
          hidden={hidden[layer.id]} onToggle={(field, value, checked) => onToggleValue(layer.id, field, value, checked)} />}
        {visible && report?.state === 'loading' && <small role="status">{t('Loading…')}</small>}
        {visible && report?.state === 'error' && (
          <small className="error" role="alert">{report.message} {t('Turn the layer off and on to try again.')}</small>
        )}
        {visible && showMetrics && report?.state === 'ready' && (
          <small>{oneDecimal(report.bytes / 1000)} kB · {t('Downloaded in {time}', { time: seconds(report.downloadMs) })} · {t('Drawn in {time}', { time: seconds(report.renderMs) })}</small>
        )}
      </LayerRow>
    )
  }

  function groupRow(group: LayerGroup, members: readonly LayerSummary[], place: Place) {
    const { id, name } = group
    const ids = members.map((layer) => layer.id).filter((layer) => !removed.has(layer))
    const shown = ids.filter((layer) => enabled.has(layer))
    const taken = ids.filter((layer) => chosen.has(layer))
    const deleting = members.length - ids.length
    const states = shown.map((layer) => reports[layer]?.state)
    return (
      <FoldingGroup key={id} name={name} drag={dragOf({ kind: 'group', id })} folded={folded.has(id)} onFold={(next) => onFold(withFold(folded, id, next))} title={
        <>
          <div>
            <label>
              {choosing === 'group' ? (
                <input key="group" type="checkbox" aria-label={t('Choose group {name}', { name })} disabled={ids.length === 0} checked={ids.length > 0 && taken.length === ids.length}
                  ref={(input) => { if (input) input.indeterminate = taken.length > 0 && taken.length < ids.length }}
                  onChange={(event) => tick(ids, event.currentTarget.checked)} />
              ) : choosing ? (
                <input key="delete" type="checkbox" aria-label={t('Delete group {name}', { name })} checked={ids.length === 0}
                  ref={(input) => { if (input) input.indeterminate = deleting > 0 && ids.length > 0 }}
                  onChange={(event) => { for (const layer of members) onRemove(layer.id, event.currentTarget.checked) }} />
              ) : (
                <input key="show" type="checkbox" aria-label={t('Group {name}', { name })} disabled={ids.length === 0} checked={ids.length > 0 && shown.length === ids.length}
                  ref={(input) => { if (input) input.indeterminate = shown.length > 0 && shown.length < ids.length }}
                  onChange={(event) => onToggle(ids, event.currentTarget.checked)} />
              )}
              <span>{ids.length === 0 ? <s>{name}</s> : name}</span>
            </label>
            {/* Folded, its layers cannot say it themselves. */}
            {folded.has(id) && (states.includes('error') ? <small className="error" role="alert">{t('Some layers did not load. Unfold the group to see why.')}</small>
              : states.includes('loading') && <small role="status">{t('Loading…')}</small>)}
            {folded.has(id) && deleting > 0 && <small>{t('{count} of {total} layers will be deleted when you save.', { count: deleting, total: members.length })}</small>}
          </div>
        </>
      } edit={editing && !choosing ? {
        arrows: arrows(t('Move group {name} up', { name }), t('Move group {name} down', { name }), place),
        editor: (
          <GroupEditor slug={slug} group={group} onUngroup={() => void ungroup(group, members)} onSaved={(next) => {
            setOrder({ busy: false, error: false, text: '' })
            editing.onSaved(next)
          }} />
        ),
      } : undefined}>
        {members.map((layer, index) => row(layer, {
          index, total: members.length,
          move: (step) => void reorder(
            blocks.flatMap((block) => block.group === group ? moved(members, index, step) : block.layers), layer.name, index + step + 1, members.length),
        }))}
      </FoldingGroup>
    )
  }

  const moveLabel = side === 'left' ? t('Move the panel to the right') : t('Move the panel to the left')
  const MoveIcon = side === 'left' ? PanelRight : PanelLeft
  return (
    <Panel id="layers" title={t('Layers')} onClose={onClose} action={
      <button type="button" className="icon move-panel" aria-label={moveLabel} title={moveLabel} onClick={() => onSide(side === 'left' ? 'right' : 'left')}>
        <MoveIcon aria-hidden size={16} />
      </button>
    }>
      {editing && <ImportForm project={project} map={editing.map} imports={editing.imports} />}
      {layers.length === 0 ? <p>{t('This project has no layers yet.')}</p> : (
        <div className="field">
          <label htmlFor="layer-search">{t('Search the visible layers')}</label>
          <input id="layer-search" type="search" value={query} maxLength={100} autoComplete="off" spellCheck={false}
            placeholder={t('Name, code, region…')} onChange={(event) => setQuery(event.currentTarget.value)} />
        </div>
      )}
      {deferred && (
        <div className="picks">
          <small role="status">
            {total === 0 ? t('No results. It may be in a hidden layer.')
              : total > maximumResults ? t('First {shown} of {total} results', { shown: maximumResults, total })
                : total === 1 ? t('1 result') : t('{count} results', { count: total })}
          </small>
          {results.map(({ feature, title, where }) => (
            <button key={`${feature.layerId}:${feature.index}`} type="button" onClick={() => onFound(feature)}>
              <span>{title}{where && <small>{where.field}: {where.value}</small>}</span>
              <small>{layers.find(({ id }) => id === feature.layerId)?.name}</small>
            </button>
          ))}
        </div>
      )}
      {canChoose && !deferred && (
        <div className="list-actions">
          <small>{choosing === 'delete' ? t('Tick the layers to delete. They will be deleted for every account when you save. That cannot be undone.')
            : choosing ? t('Tick the layers that go together. They will be drawn one after another.')
              : t('The first layer in the list is drawn on top of the others.')}</small>
          <div className="row">
            {choosing !== 'delete' && (
              <button key="group" ref={groupButton} type="button" aria-disabled={saving} onClick={() => { if (!saving) { setTicked(new Set()); setTask(choosing ? null : 'group') } }}>{choosing ? t('Cancel') : t('Group layers')}</button>
            )}
            {choosing !== 'group' && (
              <button key="delete" type="button" aria-disabled={saving} onClick={() => { if (!saving) setTask(choosing ? null : 'delete') }}>{choosing ? t('Done') : t('Delete several layers')}</button>
            )}
          </div>
          {choosing === 'group' && <GroupLayers slug={slug} layers={layers} groups={project.groups} chosen={chosen} onSaved={grouped} />}
        </div>
      )}
      <ul ref={list} className={choosing === 'delete' ? 'layer-list choosing' : 'layer-list'} hidden={deferred !== ''}>
        {blocks.map(({ group, layers: members }, index) => {
          const place: Place = {
            index, total: blocks.length,
            move: (step) => void reorder(
              moved(blocks, index, step).flatMap((block) => block.layers), group?.name ?? members[0].name, index + step + 1, blocks.length),
          }
          return group ? groupRow(group, members, place) : row(members[0], place)
        })}
      </ul>
      {editing && <p className={order.error ? 'result error' : 'result'} role="status">{order.text}</p>}
    </Panel>
  )
}
