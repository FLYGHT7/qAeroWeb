import { useId, useState } from 'react'
import { Blend, Palette } from 'lucide-react'
import { openFreeMapStyles } from '../../../shared/viewer.ts'
import type { BasemapName } from '../../../shared/viewer.ts'
import { Field } from './forms.tsx'
import type { Basemap } from './map-types.ts'
import { t } from './language.ts'

/** The names of the OpenFreeMap styles are the same in every language. */
export const BasemapOptions = () => (
  <>
    <option value="streets">{t('Streets')}</option>
    <option value="satellite">{t('Satellite')}</option>
    <optgroup label="OpenFreeMap">
      {openFreeMapStyles.map((style) => <option key={style} value={style}>{style[0].toUpperCase() + style.slice(1)}</option>)}
    </optgroup>
    <option value="none">{t('None')}</option>
  </>
)

export function BasemapControls({ basemap, onChange }: { basemap: Basemap; onChange: (basemap: Basemap) => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const percent = Math.round(basemap.opacity * 100)
  const settings = basemap.name === 'none' ? t('Background color') : t('Basemap opacity')
  return (
    <>
      <div className="glass control-group" role="group" aria-label={t('Basemap')}>
        <select aria-label={t('Basemap')} value={basemap.name} onChange={(event) => onChange({ ...basemap, name: event.currentTarget.value as BasemapName })}>
          <BasemapOptions />
        </select>
        <button type="button" className="icon" aria-label={settings} title={settings} aria-expanded={open} aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}>
          {basemap.name === 'none' ? <Palette aria-hidden size={16} /> : <Blend aria-hidden size={16} />}
        </button>
      </div>
      {open && (
        <div id={id} className="glass basemap-settings">
          {basemap.name === 'none' ? (
            <Field label={settings} type="color" value={basemap.color} onChange={(event) => onChange({ ...basemap, color: event.currentTarget.value })} />
          ) : (
            <Field label={t('Basemap opacity: {value}%', { value: percent })} type="range" min={0} max={100} step={1}
              value={percent} onChange={(event) => onChange({ ...basemap, opacity: event.currentTarget.valueAsNumber / 100 })} />
          )}
        </div>
      )}
    </>
  )
}
