import { halos, labelFonts, labelSize, maximumLabels } from '../../../shared/viewer.ts'
import type { Halo, LabelFont, LayerLabel } from '../../../shared/viewer.ts'
import { Field } from './forms.tsx'
import type { FieldList } from './use-fields.ts'
import { formatNumber, t } from './language.ts'

const fontNames: Record<LabelFont, Parameters<typeof t>[0]> = { sans: 'Sans serif', serif: 'Serif', mono: 'Monospace' }
const haloNames: Record<Halo, Parameters<typeof t>[0]> = { none: 'No halo', thin: 'Thin', wide: 'Wide' }

/** Dark text with a light halo reads well on both basemaps. */
const initial: LayerLabel = { field: '', font: 'sans', size: 14, color: '#17171b', halo: 'wide', haloColor: '#ffffff' }

/** Chooses the attribute written next to each feature, and how it looks. `undefined`: no labels. */
export function LabelFields({ saved, label, list: { fields, error }, onChange }: {
  saved: LayerLabel | undefined; label: LayerLabel | undefined; list: FieldList; onChange: (label: LayerLabel | undefined) => void
}) {
  const change = (changes: Partial<LayerLabel>) => label && onChange({ ...label, ...changes })
  return (
    <fieldset>
      <legend>{t('Labels')}</legend>
      <label className="check">
        <input type="checkbox" checked={label !== undefined}
          onChange={(event) => onChange(event.currentTarget.checked ? saved ?? initial : undefined)} />{t('Show labels')}
      </label>
      {label && error && <p className="error" role="alert">{error}</p>}
      {label && !error && !fields && <small role="status">{t('Loading attributes…')}</small>}
      {label && fields?.length === 0 && <p>{t('This layer has no attributes that can be used as labels.')}</p>}
      {label && !!fields?.length && (
        <>
          <label className="field">{t('Label text')}
            <select required value={label.field} onChange={(event) => change({ field: event.currentTarget.value })}>
              <option value="" disabled>{t('Choose one')}</option>
              {fields.map(({ name }) => <option key={name} value={name}>{name}</option>)}
            </select>
            <small>{t('One label per feature, up to {maximum} in each layer.', { maximum: formatNumber(maximumLabels) })}</small>
          </label>
          <label className="field">{t('Font')}
            <select value={label.font} onChange={(event) => change({ font: event.currentTarget.value as LabelFont })}>
              {labelFonts.map((font) => <option key={font} value={font}>{t(fontNames[font])}</option>)}
            </select>
          </label>
          <Field label={t('Text size: {value} px', { value: label.size })} type="range" min={labelSize.minimum} max={labelSize.maximum} step={1}
            value={label.size} onChange={(event) => change({ size: event.currentTarget.valueAsNumber })} />
          <Field label={t('Text color')} type="color" value={label.color} onChange={(event) => change({ color: event.currentTarget.value })} />
          <label className="field">{t('Halo')}
            <select value={label.halo} onChange={(event) => change({ halo: event.currentTarget.value as Halo })}>
              {halos.map((halo) => <option key={halo} value={halo}>{t(haloNames[halo])}</option>)}
            </select>
          </label>
          {label.halo !== 'none' && (
            <Field label={t('Halo color')} type="color" value={label.haloColor} onChange={(event) => change({ haloColor: event.currentTarget.value })} />
          )}
        </>
      )}
    </fieldset>
  )
}
