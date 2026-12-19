import type { LayerStyle, LayerSummary } from '../../../shared/viewer.ts'
import { Panel } from './forms.tsx'
import type { LayerReport } from './map-types.ts'

const number = new Intl.NumberFormat('es', { maximumFractionDigits: 1 })
const seconds = (ms: number) => `${number.format(ms / 1000)} s`

/** Color de la capa o, si depende de un atributo, una muestra de los primeros. */
export function Swatch({ style: { color, by } }: { style: LayerStyle }) {
  const colors = by?.colors.slice(0, 3).map((entry) => entry.color) ?? [color]
  const stops = colors.map((entry, index) => `${entry} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`)
  return <i className="swatch" style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} aria-hidden="true" />
}

function Legend({ style: { color, by }, name, others }: { style: LayerStyle; name: string; others: boolean }) {
  if (!by) return null
  return (
    <div className="legend">
      <small>{by.field}</small>
      <ul aria-label={`Colores de ${name} según ${by.field}`}>
        {[...by.colors, ...(others ? [{ value: 'Otros valores', color }] : [])].map((entry, index) => (
          <li key={index}><i className="swatch" style={{ background: entry.color }} aria-hidden="true" />{entry.value}</li>
        ))}
      </ul>
    </div>
  )
}

export function LayersPanel({ layers, enabled, reports, showMetrics, onToggle, onClose }: {
  layers: readonly LayerSummary[]; enabled: ReadonlySet<string>; reports: Readonly<Record<string, LayerReport>>
  /** Pesos y tiempos de carga, para medir el visor. */
  showMetrics: boolean
  onToggle: (id: string, checked: boolean) => void; onClose: () => void
}) {
  return (
    <Panel id="layers" title="Layers" onClose={onClose}>
      {layers.length === 0 && <p>Este proyecto aún no tiene capas.</p>}
      <ul className="layer-list">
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
