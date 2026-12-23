import { useDeferredValue, useId, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { ChevronDown } from 'lucide-react'
import type { ImportResult, LayerStyle, LayerSummary, ViewerProject } from '../../../shared/viewer.ts'
import { orderLayers } from './api.ts'
import { messageOf, Panel } from './forms.tsx'
import { ImportForm, LayerEditor } from './LayerForms.tsx'
import { LayerSymbol } from './LayerSymbol.tsx'
import type { Feature, LayerReport, MapHandle } from './map-types.ts'
import { maximumResults } from './search.ts'
import type { search } from './search.ts'
import { formatNumber, t } from './language.ts'

const oneDecimal = (value: number) => formatNumber(value, { maximumFractionDigits: 1 })
const seconds = (ms: number) => `${oneDecimal(ms / 1000)} s`

/** The layer color or, if it depends on an attribute, a sample of the first ones. */
function Swatch({ slug, style }: { slug: string; style: LayerStyle }) {
  const { color, by, icon } = style
  if (icon) return <LayerSymbol slug={slug} color={by?.colors[0].color ?? color} style={style} />
  const colors = by?.colors.slice(0, 3).map((entry) => entry.color) ?? [color]
  const stops = colors.map((entry, index) => `${entry} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`)
  return <i className="swatch" style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} aria-hidden="true" />
}

function Legend({ slug, style, name, others }: { slug: string; style: LayerStyle; name: string; others: boolean }) {
  const { color, by } = style
  if (!by) return null
  return (
    <div className="legend">
      {/* With custom texts, the attribute's technical name is not needed. */}
      {by.colors.some(({ label }) => !label) && <small>{by.field}</small>}
      <ul aria-label={t('Legend of {name}', { name })}>
        {by.colors.map((entry) => (
          <li key={entry.value}><LayerSymbol slug={slug} color={entry.color} style={style} /><span>{entry.label ?? entry.value}</span></li>
        ))}
        {others && <li><LayerSymbol slug={slug} color={color} style={style} /><span>Otros valores</span></li>}
      </ul>
    </div>
  )
}

/** What managing the layers needs. Only for whoever can edit the project. */
export interface LayerEditing {
  map: RefObject<MapHandle | null>
  onSaved: (project: ViewerProject) => void
  onImported: (result: ImportResult) => void
}

function LayerRow({ name, title, edit, children }: {
  name: string; title: ReactNode; edit?: { arrows: ReactNode; editor: ReactNode }; children: ReactNode
}) {
  // The editor is created the first time it opens, and closing it keeps what was not saved.
  const [open, setOpen] = useState<boolean>()
  const id = useId()
  return (
    <li>
      <div className="layer-title">
        {title}
        {edit && (
          <button type="button" className="edit-layer" aria-expanded={open === true} aria-controls={open === undefined ? undefined : id}
            aria-label={t('Edit {name}', { name })} title={t('Edit {name}', { name })} onClick={() => setOpen(!open)}>
            <ChevronDown aria-hidden size={16} />
          </button>
        )}
        {edit?.arrows}
      </div>
      {children}
      {edit && open !== undefined && <div id={id} hidden={!open}>{edit.editor}</div>}
    </li>
  )
}

export function LayersPanel({ project, editing, enabled, reports, showMetrics, find, onToggle, onFound, onClose }: {
  project: ViewerProject; editing?: LayerEditing; enabled: ReadonlySet<string>; reports: Readonly<Record<string, LayerReport>>
  /** Load sizes and times, for measuring the viewer. */
  showMetrics: boolean
  find: (query: string) => ReturnType<typeof search>
  onFound: (feature: Feature) => void
  onToggle: (id: string, checked: boolean) => void; onClose: () => void
}) {
  const { slug, layers, icons } = project
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query.trim())
  const { results, total } = find(deferred)
  const [order, setOrder] = useState<{ busy: boolean; error: boolean; text: string }>({ busy: false, error: false, text: '' })

  async function move(index: number, step: -1 | 1) {
    if (!editing || order.busy) return
    const ids = layers.map(({ id }) => id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + step, 0, id)
    setOrder({ busy: true, error: false, text: '' })
    try {
      editing.onSaved(await orderLayers(slug, ids))
      setOrder({ busy: false, error: false, text: t('{name}: position {position} of {total}.', { name: layers[index].name, position: index + step + 1, total: layers.length }) })
    } catch (error) {
      setOrder({ busy: false, error: true, text: messageOf(error) })
    }
  }

  const editOf = (layer: LayerSummary, index: number) => editing && {
    // aria-disabled keeps the keyboard focus on reaching either end.
    arrows: (
      <>
        <button type="button" aria-label={t('Move {name} up', { name: layer.name })} aria-disabled={index === 0}
          onClick={() => index > 0 && void move(index, -1)}>↑</button>
        <button type="button" aria-label={t('Move {name} down', { name: layer.name })} aria-disabled={index === layers.length - 1}
          onClick={() => index < layers.length - 1 && void move(index, 1)}>↓</button>
      </>
    ),
    editor: (
      <LayerEditor slug={slug} icons={icons} layer={layer} onSaved={(next) => {
        setOrder({ busy: false, error: false, text: '' })
        editing.onSaved(next)
      }} />
    ),
  }

  return (
    <Panel id="layers" title={t('Layers')} onClose={onClose}>
      {editing && <ImportForm project={project} map={editing.map} onImported={editing.onImported} />}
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
      {editing && layers.length > 1 && !deferred && <small>{t('The first layer in the list is drawn on top of the others.')}</small>}
      <ul className="layer-list" hidden={deferred !== ''}>
        {layers.map((layer, index) => {
          const report = reports[layer.id]
          const visible = enabled.has(layer.id)
          return (
            <LayerRow key={layer.id} name={layer.name} edit={editOf(layer, index)} title={
              <label>
                <input type="checkbox" checked={visible} onChange={(event) => onToggle(layer.id, event.currentTarget.checked)} />
                <Swatch slug={slug} style={layer.style} />
                <span>{layer.name}</span>
              </label>
            }>
              {visible && <Legend slug={slug} style={layer.style} name={layer.name} others={report?.state === 'ready' && report.hasOthers} />}
              {visible && report?.state === 'loading' && <small role="status">{t('Loading…')}</small>}
              {visible && report?.state === 'error' && (
                <small className="error" role="alert">{report.message} {t('Turn the layer off and on to try again.')}</small>
              )}
              {visible && showMetrics && report?.state === 'ready' && (
                <small>{oneDecimal(report.bytes / 1000)} kB · {t('Downloaded in {time}', { time: seconds(report.downloadMs) })} · {t('Drawn in {time}', { time: seconds(report.renderMs) })}</small>
              )}
            </LayerRow>
          )
        })}
      </ul>
      {editing && <p className={order.error ? 'result error' : 'result'} role="status">{order.text}</p>}
    </Panel>
  )
}
