import { useEffect } from 'react'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { Panel } from './forms.tsx'
import { maximumPicks } from './map-types.ts'
import type { Feature } from './map-types.ts'
import { titleOf } from './symbology.ts'
import { t } from './language.ts'

/** Features under the clicked point, and which one is shown. */
export interface Picked {
  features: Feature[]
  index: number
}

/** KML files keep HTML in their description. It is parsed in an inert document and only its text is used. */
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
  const hidden = layers.find(({ id }) => id === feature.layerId)?.hiddenFields ?? []
  const all = Object.entries(feature.properties)
  const entries = all.filter(([name]) => !hidden.includes(name))

  useEffect(() => {
    // After clicking another point, the keyboard and screen readers move to the feature panel.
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
        <div className="picks" role="group" aria-label={t('Features at this point')}>
          <small>{features.length < maximumPicks ? t('{count} features at this point', { count: features.length })
            : t('The first {count} features at this point. Zoom in to separate them.', { count: maximumPicks })}</small>
          <div className="pick-list">
            {features.map((entry, position) => (
              <button key={`${entry.index}:${entry.layerId}`} type="button" aria-pressed={position === index} onClick={() => onSelect(position)}>
                <span>{titleOf(entry.properties) || t('Feature {number}', { number: entry.index + 1 })}</span><small>{layerName(entry)}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="hint">{t('Layer: {name}', { name: layerName(feature) })}</p>
      {entries.length === 0 ? <p>{all.length ? t('The attributes of this layer are hidden.') : t('This feature has no attributes.')}</p> : (
        <dl>
          {entries.map(([name, value]) => (
            <div key={name}><dt>{name}</dt><dd>{display(name, value) || <span className="hint">{t('No data')}</span>}</dd></div>
          ))}
        </dl>
      )}
    </Panel>
  )
}
