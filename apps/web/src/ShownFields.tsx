import { useEffect, useState } from 'react'
import { getAttributes } from './api.ts'
import { messageOf } from './forms.tsx'
import { t } from './language.ts'

/** Chooses which attributes of the layer are shown. `undefined`: all of them, the new ones too. */
export function ShownFields({ slug, layerId, hidden, onChange }: {
  slug: string; layerId: string; hidden: readonly string[] | undefined; onChange: (hidden: string[] | undefined) => void
}) {
  const [names, setNames] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const active = hidden !== undefined

  useEffect(() => {
    if (!active) return
    const abort = new AbortController()
    setError('')
    void getAttributes(slug, layerId, abort.signal).then(setNames).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [active, slug, layerId])

  return (
    <fieldset>
      <legend>{t('Attributes')}</legend>
      <label className="check">
        <input type="checkbox" checked={active} onChange={(event) => onChange(event.currentTarget.checked ? [] : undefined)} />{t('Choose which ones are shown')}
      </label>
      {hidden && error && <p className="error" role="alert">{error}</p>}
      {hidden && !error && !names && <small role="status">{t('Loading attributes…')}</small>}
      {hidden && names?.length === 0 && <p>{t('This layer has no attributes.')}</p>}
      {hidden && !!names?.length && (
        <>
          <div className="shown-fields">
            {names.map((name) => (
              <label key={name} className="check">
                <input type="checkbox" checked={!hidden.includes(name)}
                  onChange={(event) => onChange(event.currentTarget.checked ? hidden.filter((other) => other !== name) : [...hidden, name])} />
                <span>{name}</span>
              </label>
            ))}
          </div>
          <small>{t('The others are not shown or searched, but they are still in the data of the layer.')}</small>
        </>
      )}
    </fieldset>
  )
}
