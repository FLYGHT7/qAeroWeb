import { useEffect, useState } from 'react'
import type { LayerField, LayerStyle, LayerSummary, ValueColor } from '../../../shared/viewer.ts'
import { getFields } from './api.ts'
import { messageOf } from './forms.tsx'
import { proposeColors } from './symbology.ts'

const byValue = new Intl.Collator('es', { numeric: true })
const integer = new Intl.NumberFormat('es')

/** `undefined`: un solo color. Sin campo: todavía no se ha elegido. */
export type ColorChoice = LayerStyle['by']

/** Elige entre un color para toda la capa o uno por cada valor de un atributo. */
export function ColorFields({ slug, layer, choice, onChange }: {
  slug: string; layer: LayerSummary; choice: ColorChoice; onChange: (choice: ColorChoice) => void
}) {
  const [fields, setFields] = useState<LayerField[] | null>(null)
  const [error, setError] = useState('')
  const active = choice !== undefined

  useEffect(() => {
    if (!active) return
    const abort = new AbortController()
    setError('')
    void getFields(slug, layer.id, abort.signal).then(setFields).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [active, slug, layer.id])

  function select(name: string) {
    const values = (fields?.find((field) => field.name === name)?.values ?? []).map(({ value }) => value).sort(byValue.compare)
    const saved = layer.style.by?.field === name ? layer.style.by.colors : []
    const labels = new Map(saved.map(({ value, label }) => [value, label]))
    const colors = proposeColors(values, Object.fromEntries(saved.map(({ value, color }) => [value, color])))
    onChange({ field: name, colors: values.map((value) => ({ value, color: colors[value], label: labels.get(value) })) })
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
        <legend>Color</legend>
        <label className="check">
          <input type="radio" name={mode} checked={!active} onChange={() => onChange(undefined)} />Un color
        </label>
        <label className="check">
          <input type="radio" name={mode} checked={active}
            onChange={() => onChange(layer.style.by ?? { field: '', colors: [] })} />Según un atributo
        </label>
      </fieldset>
      {active && error && <p className="error" role="alert">{error}</p>}
      {active && !error && !fields && <small role="status">Cargando atributos…</small>}
      {active && fields?.length === 0 && <p>Esta capa no tiene atributos que sirvan para darle color.</p>}
      {active && !!fields?.length && (
        <label className="field">Atributo
          <select required value={choice.field} onChange={(event) => select(event.currentTarget.value)}>
            <option value="" disabled>Elige uno</option>
            {fields.map(({ name, total }) => (
              <option key={name} value={name}>{name} ({integer.format(total)} {total === 1 ? 'valor' : 'valores'})</option>
            ))}
          </select>
          {field && field.total > field.values.length && (
            <small>Solo los {field.values.length} valores más frecuentes tienen color propio. Los demás usan el color del resto.</small>
          )}
        </label>
      )}
      {active && choice.colors.length > 0 && (
        <ul className="value-colors" aria-label={`Colores según ${choice.field}`}>
          {choice.colors.map(({ value, color, label = '' }) => {
            const features = field?.values.find((entry) => entry.value === value)?.features
            return (
              <li key={value}>
                <label>
                  <input type="color" value={color} onChange={(event) => change(value, { color: event.target.value })} />
                  <span>{value}</span>
                </label>
                {features !== undefined && <small>{integer.format(features)} {features === 1 ? 'elemento' : 'elementos'}</small>}
                <input type="text" className="value-label" aria-label={`Texto de la leyenda para ${value}`} placeholder="Texto de la leyenda"
                  maxLength={200} autoComplete="off" value={label} onChange={(event) => change(value, { label: event.target.value })} />
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
