import { useEffect } from 'react'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { Panel } from './forms.tsx'
import { maximumPicks } from './map-types.ts'
import type { Feature } from './map-types.ts'
import { titleOf } from './symbology.ts'

/** Elementos bajo el punto pulsado y cuál se muestra. */
export interface Picked {
  features: Feature[]
  index: number
}

/** Los KML guardan HTML en su descripción. Se lee en un documento inerte y solo se usa su texto. */
function plainText(html: string): string {
  const page = new DOMParser().parseFromString(html.replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b/gi, '\n$&').replace(/<\/t[dh]>/gi, ' $&'), 'text/html')
  for (const element of page.querySelectorAll('script, style')) element.remove()
  return (page.body.textContent ?? '').replace(/[^\S\n]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim()
}

function display(name: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return name.toLowerCase() === 'description' ? plainText(String(value)) : String(value)
}

export function FeaturePanel({ picked: { features, index }, layers, onSelect, onClose }: {
  picked: Picked; layers: readonly LayerSummary[]; onSelect: (index: number) => void; onClose: () => void
}) {
  const layerName = ({ layerId }: Feature) => layers.find(({ id }) => id === layerId)?.name ?? ''
  const feature = features[index]
  const entries = Object.entries(feature.properties)

  useEffect(() => {
    // Al pulsar otro punto, el teclado y los lectores de pantalla pasan a la ficha.
    document.getElementById('feature')?.focus({ preventScroll: true })
  }, [features])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <Panel id="feature" title={titleOf(feature.properties) || layerName(feature)} onClose={onClose}>
      {features.length > 1 && (
        <div className="picks" role="group" aria-label="Elementos en este punto">
          <small>{features.length < maximumPicks ? `${features.length} elementos en este punto`
            : `Los primeros ${maximumPicks} elementos en este punto. Acerca el mapa para separarlos.`}</small>
          <div className="pick-list">
            {features.map((entry, position) => (
              <button key={`${entry.index}:${entry.layerId}`} type="button" aria-pressed={position === index} onClick={() => onSelect(position)}>
                <span>{titleOf(entry.properties) || `Elemento ${entry.index + 1}`}</span><small>{layerName(entry)}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="hint">Capa: {layerName(feature)}</p>
      {entries.length === 0 ? <p>Este elemento no tiene atributos.</p> : (
        <dl>
          {entries.map(([name, value]) => (
            <div key={name}><dt>{name}</dt><dd>{display(name, value) || <span className="hint">Sin dato</span>}</dd></div>
          ))}
        </dl>
      )}
    </Panel>
  )
}
