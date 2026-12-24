import { useEffect, useState } from 'react'
import type { LayerField } from '../../../shared/viewer.ts'
import { getFields } from './api.ts'
import { messageOf } from './forms.tsx'

export interface FieldList {
  /** `null` until they load. */
  fields: LayerField[] | null
  error: string
}

/** The attributes of a layer. They are only requested when `active`. */
export function useFields(slug: string, layerId: string, active: boolean): FieldList {
  const [fields, setFields] = useState<LayerField[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!active) return
    const abort = new AbortController()
    setError('')
    void getFields(slug, layerId, abort.signal).then(setFields).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [active, slug, layerId])

  return { fields, error }
}
