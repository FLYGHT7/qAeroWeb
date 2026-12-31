import { useId, useState } from 'react'
import { Blend, Palette } from 'lucide-react'
import { basemaps } from '../../../shared/viewer.ts'
import { Field } from './forms.tsx'
import type { Basemap } from './map-types.ts'
import { t } from './language.ts'

export const basemapLabels = { streets: 'Streets', satellite: 'Satellite', none: 'None' } as const

export function BasemapControls({ basemap, onChange }: { basemap: Basemap; onChange: (basemap: Basemap) => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const percent = Math.round(basemap.opacity * 100)
  const settings = basemap.name === 'none' ? t('Background color') : t('Basemap opacity')
  return (
    <>
      <div className="glass control-group" role="group" aria-label={t('Basemap')}>
        {basemaps.map((name) => (
          <button key={name} type="button" aria-pressed={basemap.name === name} onClick={() => onChange({ ...basemap, name })}>{t(basemapLabels[name])}</button>
        ))}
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
