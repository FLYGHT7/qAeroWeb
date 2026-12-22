import { useDeferredValue, useState } from 'react'
import type { LayerStyle, LayerSummary } from '../../../shared/viewer.ts'
import { Panel } from './forms.tsx'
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

export function LayersPanel({ slug, layers, enabled, reports, showMetrics, find, onToggle, onFound, onClose }: {
  slug: string; layers: readonly LayerSummary[]; enabled: ReadonlySet<string>; reports: Readonly<Record<string, LayerReport>>
  /** Load sizes and times, for measuring the viewer. */
  showMetrics: boolean
  find: (query: string) => ReturnType<typeof search>
  onFound: (feature: Feature) => void
  onToggle: (id: string, checked: boolean) => void; onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query.trim())
  const { results, total } = find(deferred)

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
        {layers.map((layer) => {
          const report = reports[layer.id]
          const visible = enabled.has(layer.id)
          return (
            <li key={layer.id}>
              <label>
                <input type="checkbox" checked={visible} onChange={(event) => onToggle(layer.id, event.currentTarget.checked)} />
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
        })}
      </ul>
    </Panel>
  )
}
