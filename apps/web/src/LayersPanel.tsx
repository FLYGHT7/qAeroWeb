import { useDeferredValue, useState } from 'react'
import type { LayerIcon, LayerStyle, LayerSummary } from '../../../shared/viewer.ts'
import { Panel } from './forms.tsx'
import { iconChoices } from './icons.tsx'
import type { Feature, LayerReport } from './map-types.ts'
import { maximumResults } from './search.ts'
import type { search } from './search.ts'
import { isLight } from './symbology.ts'

const number = new Intl.NumberFormat('es', { maximumFractionDigits: 1 })
const seconds = (ms: number) => `${number.format(ms / 1000)} s`

function Symbol({ color, icon }: { color: string; icon?: LayerIcon }) {
  if (!icon) return <i className="swatch" style={{ background: color }} aria-hidden="true" />
  const { Icon } = iconChoices[icon]
  return (
    <i className="symbol" style={{ background: color, color: isLight(color) ? '#17171b' : '#fff' }} aria-hidden="true"><Icon size={12} /></i>
  )
}

/** Color de la capa o, si depende de un atributo, una muestra de los primeros. */
export function Swatch({ style: { color, by, icon } }: { style: LayerStyle }) {
  if (icon) return <Symbol color={by?.colors[0].color ?? color} icon={icon} />
  const colors = by?.colors.slice(0, 3).map((entry) => entry.color) ?? [color]
  const stops = colors.map((entry, index) => `${entry} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`)
  return <i className="swatch" style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} aria-hidden="true" />
}

function Legend({ style: { color, by, icon }, name, others }: { style: LayerStyle; name: string; others: boolean }) {
  if (!by) return null
  return (
    <div className="legend">
      {/* Con textos propios, el nombre técnico del atributo sobra. */}
      {by.colors.some(({ label }) => !label) && <small>{by.field}</small>}
      <ul aria-label={`Leyenda de ${name}`}>
        {by.colors.map((entry) => (
          <li key={entry.value}><Symbol color={entry.color} icon={icon} /><span>{entry.label ?? entry.value}</span></li>
        ))}
        {others && <li><Symbol color={color} icon={icon} /><span>Otros valores</span></li>}
      </ul>
    </div>
  )
}

export function LayersPanel({ layers, enabled, reports, showMetrics, find, onToggle, onFound, onClose }: {
  layers: readonly LayerSummary[]; enabled: ReadonlySet<string>; reports: Readonly<Record<string, LayerReport>>
  /** Pesos y tiempos de carga, para medir el visor. */
  showMetrics: boolean
  find: (query: string) => ReturnType<typeof search>
  onFound: (feature: Feature) => void
  onToggle: (id: string, checked: boolean) => void; onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query.trim())
  const { results, total } = find(deferred)

  return (
    <Panel id="layers" title="Layers" onClose={onClose}>
      {layers.length === 0 ? <p>Este proyecto aún no tiene capas.</p> : (
        <div className="field">
          <label htmlFor="layer-search">Buscar en las capas encendidas</label>
          <input id="layer-search" type="search" value={query} maxLength={100} autoComplete="off" spellCheck={false}
            placeholder="Nombre, código, departamento…" onChange={(event) => setQuery(event.currentTarget.value)} />
        </div>
      )}
      {deferred && (
        <div className="picks">
          <small role="status">
            {total === 0 ? 'Sin resultados. Puede estar en una capa apagada.'
              : total > maximumResults ? `Primeros ${maximumResults} de ${total} resultados`
                : total === 1 ? '1 resultado' : `${total} resultados`}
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
                <Swatch style={layer.style} />
                <span>{layer.name}</span>
              </label>
              {visible && <Legend style={layer.style} name={layer.name} others={report?.state === 'ready' && report.hasOthers} />}
              {visible && report?.state === 'loading' && <small role="status">Cargando…</small>}
              {visible && report?.state === 'error' && (
                <small className="error" role="alert">{report.message} Desactiva y vuelve a activar la capa para reintentar.</small>
              )}
              {visible && showMetrics && report?.state === 'ready' && (
                <small>{number.format(report.bytes / 1000)} kB · Descarga {seconds(report.downloadMs)} · Dibujada en {seconds(report.renderMs)}</small>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
