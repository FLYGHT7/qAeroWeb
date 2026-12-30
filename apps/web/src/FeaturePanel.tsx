import { useEffect, useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { PanelLeft, PictureInPicture2, ScanSearch } from 'lucide-react'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { popupPlace } from './feature-place.ts'
import { Panel } from './forms.tsx'
import { maximumPicks } from './map-types.ts'
import type { Feature, MapHandle, Position } from './map-types.ts'
import { titleOf } from './symbology.ts'
import { t } from './language.ts'

/** Features under the clicked point, and which one is shown. */
export interface Picked {
  features: Feature[]
  index: number
  /** Where the map was clicked. Missing if the feature was chosen in a list. */
  at?: Position
  /** The focus stays where it was: in the attribute table. */
  keepFocus?: boolean
}

/** KML files keep HTML in their description. It is parsed in an inert document and only its text is used. */
function plainText(html: string): string {
  const page = new DOMParser().parseFromString(html.replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b/gi, '\n$&').replace(/<\/t[dh]>/gi, ' $&'), 'text/html')
  for (const element of page.querySelectorAll('script, style')) element.remove()
  return (page.body.textContent ?? '').replace(/[^\S\n]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim()
}

/** The text of an attribute. Empty without a value. */
export function display(name: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return name.toLowerCase() === 'description' ? plainText(String(value)) : String(value)
}

/** What is known of the chosen feature. With `popup`, it follows the feature inside the element that contains it. */
export function FeaturePanel({ picked: { features, index, at, keepFocus }, layers, map, popup, onPopup, onGo, onSelect, onClose }: {
  picked: Picked; layers: readonly LayerSummary[]; map: RefObject<MapHandle | null>
  popup: boolean; onPopup: (popup: boolean) => void; onGo: (feature: Feature) => void; onSelect: (index: number) => void; onClose: () => void
}) {
  const layerName = ({ layerId }: Feature) => layers.find(({ id }) => id === layerId)?.name ?? ''
  const feature = features[index]
  const hidden = layers.find(({ id }) => id === feature.layerId)?.hiddenFields ?? []
  const all = Object.entries(feature.properties)
  const entries = all.filter(([name]) => !hidden.includes(name))

  useEffect(() => {
    // After clicking another point, the keyboard and screen readers move to the feature panel.
    if (!keepFocus) document.getElementById('feature')?.focus({ preventScroll: true })
  }, [features, keepFocus])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useLayoutEffect(() => {
    const box = document.getElementById('feature')
    const room = box?.parentElement
    if (!popup || !room) return
    let point = { x: 0, y: 0 }
    function place() {
      if (!box || !room) return
      const { left, top } = popupPlace(
        { x: point.x - room.offsetLeft, y: point.y - room.offsetTop },
        { width: box.offsetWidth, height: box.offsetHeight }, { width: room.clientWidth, height: room.clientHeight },
      )
      box.style.translate = `${left}px ${top}px`
    }
    const stop = map.current?.follow(feature, at, (next) => {
      point = { x: next.x, y: next.y }
      place()
    })
    const sizes = new ResizeObserver(place)
    sizes.observe(room)
    sizes.observe(box)
    return () => {
      stop?.()
      sizes.disconnect()
      box.style.translate = ''
    }
  }, [popup, feature, at, map])

  const placeLabel = popup ? t('Show in a panel') : t('Show in a popup')
  const PlaceIcon = popup ? PanelLeft : PictureInPicture2
  const actions = (
    <>
      <button type="button" className="icon" aria-label={t('Go to the feature')} title={t('Go to the feature')} onClick={() => onGo(feature)}>
        <ScanSearch aria-hidden size={16} />
      </button>
      <button type="button" className="icon" aria-label={placeLabel} title={placeLabel} onClick={() => onPopup(!popup)}>
        <PlaceIcon aria-hidden size={16} />
      </button>
    </>
  )

  return (
    <Panel id="feature" title={titleOf(feature.properties) || layerName(feature)} action={actions} onClose={onClose}>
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
