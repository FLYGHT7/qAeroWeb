import { useDeferredValue, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import type { LayerGroup, LayerStyle, LayerSummary } from '../../../shared/viewer.ts'
import { Panel } from './forms.tsx'
import { blocksOf } from './layer-groups.ts'
import { LayerSymbol } from './LayerSymbol.tsx'
import type { Feature, LayerReport } from './map-types.ts'
import { maximumResults } from './search.ts'
import type { search } from './search.ts'
import { formatNumber, t } from './language.ts'

const oneDecimal = (value: number) => formatNumber(value, { maximumFractionDigits: 1 })
const seconds = (ms: number) => `${oneDecimal(ms / 1000)} s`

/** The layer color or, if it depends on an attribute, a sample of the first ones. */
export function Swatch({ slug, style }: { slug: string; style: LayerStyle }) {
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

/** A group of layers that folds. `title` goes beside the button. */
export function FoldingGroup({ name, folded, onFold, title, children, className }: {
  name: string; folded: boolean; onFold: (folded: boolean) => void; title: ReactNode; children: ReactNode; className: string
}) {
  const id = useId()
  return (
    <li className="layer-group">
      <div className="group-title">
        <button type="button" className="fold" aria-expanded={!folded} aria-controls={id} aria-label={t('Layers of {name}', { name })}
          onClick={() => onFold(!folded)}><ChevronDown aria-hidden size={16} /></button>
        {title}
      </div>
      <ul id={id} className={className} hidden={folded}>{children}</ul>
    </li>
  )
}

/** The set with the group folded or not. */
export function withFold(current: ReadonlySet<string>, id: string, folded: boolean): ReadonlySet<string> {
  const next = new Set(current)
  if (folded) next.add(id)
  else next.delete(id)
  return next
}

export function LayersPanel({ slug, layers, groups, enabled, reports, showMetrics, find, folded, onFold, onToggle, onFound, onClose }: {
  slug: string; layers: readonly LayerSummary[]; groups: readonly LayerGroup[]; enabled: ReadonlySet<string>; reports: Readonly<Record<string, LayerReport>>
  /** Load sizes and times, for measuring the viewer. */
  showMetrics: boolean
  find: (query: string) => ReturnType<typeof search>
  onFound: (feature: Feature) => void
  /** The ids of the folded groups. */
  folded: ReadonlySet<string>; onFold: (folded: ReadonlySet<string>) => void
  onToggle: (ids: readonly string[], checked: boolean) => void; onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query.trim())
  const { results, total } = find(deferred)

  function row(layer: LayerSummary) {
    const report = reports[layer.id]
    const visible = enabled.has(layer.id)
    return (
      <li key={layer.id}>
        <label>
          <input type="checkbox" checked={visible} onChange={(event) => onToggle([layer.id], event.currentTarget.checked)} />
          <Swatch slug={slug} style={layer.style} />
          <span>{layer.name}</span>
        </label>
        {visible && <Legend slug={slug} style={layer.style} name={layer.name} others={report?.state === 'ready' && report.hasOthers} />}
        {visible && report?.state === 'loading' && <small role="status">{t('Loading…')}</small>}
        {visible && report?.state === 'error' && (
          <small className="error" role="alert">{report.message} {t('Turn the layer off and on to try again.')}</small>
        )}
        {visible && showMetrics && report?.state === 'ready' && (
          <small>{oneDecimal(report.bytes / 1000)} kB · {t('Downloaded in {time}', { time: seconds(report.downloadMs) })} · {t('Drawn in {time}', { time: seconds(report.renderMs) })}</small>
        )}
      </li>
    )
  }

  function groupRow({ id, name }: LayerGroup, members: readonly LayerSummary[]) {
    const ids = members.map((layer) => layer.id)
    const shown = ids.filter((layer) => enabled.has(layer))
    const states = shown.map((layer) => reports[layer]?.state)
    return (
      <FoldingGroup key={id} name={name} className="layer-list" folded={folded.has(id)} onFold={(next) => onFold(withFold(folded, id, next))} title={
        <div>
          <label>
            <input type="checkbox" aria-label={t('Group {name}', { name })} checked={shown.length === ids.length}
              ref={(input) => { if (input) input.indeterminate = shown.length > 0 && shown.length < ids.length }}
              onChange={(event) => onToggle(ids, event.currentTarget.checked)} />
            <span>{name}</span>
          </label>
          {/* Folded, its layers cannot say it themselves. */}
          {folded.has(id) && (states.includes('error') ? <small className="error" role="alert">{t('Some layers did not load. Unfold the group to see why.')}</small>
            : states.includes('loading') && <small role="status">{t('Loading…')}</small>)}
        </div>
      }>{members.map(row)}</FoldingGroup>
    )
  }

  return (
    <Panel id="layers" title={t('Layers')} onClose={onClose}>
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
      <ul className="layer-list" hidden={deferred !== ''}>
        {blocksOf(layers, groups).map(({ group, layers: members }) => group ? groupRow(group, members) : row(members[0]))}
      </ul>
    </Panel>
  )
}
