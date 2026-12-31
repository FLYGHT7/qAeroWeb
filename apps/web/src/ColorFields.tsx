import type { LayerStyle, LayerSummary, ProjectIcon, ValueColor } from '../../../shared/viewer.ts'
import { IconSelect } from './IconSelect.tsx'
import type { IconStyle } from './IconSelect.tsx'
import { proposeColors } from './symbology.ts'
import type { FieldList } from './use-fields.ts'
import { featureCount, formatNumber, t } from './language.ts'

const byValue = new Intl.Collator('es', { numeric: true })

/** `undefined`: a single color. No field: not chosen yet. */
export type ColorChoice = LayerStyle['by']

/** Chooses between one color for the whole layer and one for each value of an attribute. */
export function ColorFields({ layer, list: { fields, error }, choice, onChange, slug, icons, icon }: {
  layer: LayerSummary; list: FieldList; choice: ColorChoice; onChange: (choice: ColorChoice) => void
  slug: string; icons: readonly ProjectIcon[]
  /** The icon of the layer, for the values without their own. */
  icon: IconStyle
}) {
  const active = choice !== undefined

  function select(name: string) {
    const values = (fields?.find((field) => field.name === name)?.values ?? []).map(({ value }) => value).sort(byValue.compare)
    const saved = layer.style.by?.field === name ? layer.style.by.colors : []
    const chosen = new Map(saved.map(({ value, label, icon }) => [value, { label, icon }]))
    const colors = proposeColors(values, Object.fromEntries(saved.map(({ value, color }) => [value, color])))
    onChange({ field: name, colors: values.map((value) => ({ value, color: colors[value], ...chosen.get(value) })) })
  }

  const change = (value: string, changes: Partial<ValueColor>) => choice && onChange({
    field: choice.field,
    colors: choice.colors.map((entry) => entry.value === value ? { ...entry, ...changes } : entry),
  })

  const field = fields?.find(({ name }) => name === choice?.field)
  const mode = `mode-${layer.id}`
  return (
    <>
      <fieldset>
        <legend>{t('Color')}</legend>
        <label className="check">
          <input type="radio" name={mode} checked={!active} onChange={() => onChange(undefined)} />{t('One color')}
        </label>
        <label className="check">
          <input type="radio" name={mode} checked={active}
            onChange={() => onChange(layer.style.by ?? { field: '', colors: [] })} />{t('By attribute')}
        </label>
      </fieldset>
      {active && error && <p className="error" role="alert">{error}</p>}
      {active && !error && !fields && <small role="status">{t('Loading attributes…')}</small>}
      {active && fields?.length === 0 && <p>{t('This layer has no attributes that can be used to color it.')}</p>}
      {active && !!fields?.length && (
        <label className="field">{t('Attribute')}
          <select required value={choice.field} onChange={(event) => select(event.currentTarget.value)}>
            <option value="" disabled>{t('Choose one')}</option>
            {fields.map(({ name, total }) => (
              <option key={name} value={name}>{name} ({total === 1 ? t('1 value') : t('{count} values', { count: formatNumber(total) })})</option>
            ))}
          </select>
          {field && field.total > field.values.length && (
            <small>{t('Only the {count} most frequent values have their own color. The others use the color for the rest.', { count: field.values.length })}</small>
          )}
        </label>
      )}
      {active && choice.colors.length > 0 && (
        <ul className="value-colors" aria-label={t('Colors by {field}', { field: choice.field })}>
          {choice.colors.map(({ value, color, label = '', icon: own }) => {
            const features = field?.values.find((entry) => entry.value === value)?.features
            return (
              <li key={value}>
                <label>
                  <input type="color" value={color} onChange={(event) => change(value, { color: event.target.value })} />
                  <span>{value}</span>
                </label>
                {features !== undefined && <small>{featureCount(features)}</small>}
                {layer.shapes.includes('point') && (
                  <IconSelect slug={slug} icons={icons} value={own} none={t('Same icon as the layer')} aria-label={t('Icon for {value}', { value })}
                    shown={{ ...icon, icon: own ?? icon.icon }} color={color} onChange={(next) => change(value, { icon: next })} />
                )}
                <input type="text" className="value-label" aria-label={t('Legend text for {value}', { value })} placeholder={t('Legend text')}
                  maxLength={200} autoComplete="off" value={label} onChange={(event) => change(value, { label: event.target.value })} />
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
