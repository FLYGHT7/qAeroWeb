import { useId, useState } from 'react'
import { Blend } from 'lucide-react'
import { Field } from './forms.tsx'
import type { Basemap } from './map-types.ts'
import { t } from './language.ts'

export function BasemapControls({ basemap, onChange }: { basemap: Basemap; onChange: (basemap: Basemap) => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const percent = Math.round(basemap.opacity * 100)
  return (
    <>
      <div className="glass control-group" role="group" aria-label={t('Basemap')}>
        <button type="button" aria-pressed={basemap.name === 'streets'} onClick={() => onChange({ ...basemap, name: 'streets' })}>{t('Streets')}</button>
        <button type="button" aria-pressed={basemap.name === 'satellite'} onClick={() => onChange({ ...basemap, name: 'satellite' })}>{t('Satellite')}</button>
        <button type="button" className="icon" aria-label={t('Basemap opacity')} title={t('Basemap opacity')} aria-expanded={open} aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}>
          <Blend aria-hidden size={16} />
        </button>
      </div>
      {open && (
        <div id={id} className="glass basemap-opacity">
          <Field label={t('Basemap opacity: {value}%', { value: percent })} type="range" min={0} max={100} step={1}
            value={percent} onChange={(event) => onChange({ ...basemap, opacity: event.currentTarget.valueAsNumber / 100 })} />
        </div>
      )}
    </>
  )
}
