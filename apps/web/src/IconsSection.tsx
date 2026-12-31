import { useEffect, useState } from 'react'
import { maximumIconBytes, maximumIcons } from '../../../shared/viewer.ts'
import type { ViewerProject } from '../../../shared/viewer.ts'
import { ApiError, deleteIcon, listIcons, uploadIcons } from './api.ts'
import { ActionForm, Field, messageOf } from './forms.tsx'
import { isVisible, rememberIcons } from './icon-image.ts'
import { WholeIcon } from './LayerSymbol.tsx'
import { t } from './language.ts'

interface IconFile { name: string; svg: string }

/** The API receives up to 1 MB at a time. */
const maximumBatch = 900_000

function batches(icons: readonly IconFile[]): IconFile[][] {
  const encoder = new TextEncoder()
  const result: IconFile[][] = []
  let bytes = Infinity
  for (const icon of icons) {
    const size = encoder.encode(JSON.stringify(icon)).length + 1
    if (bytes + size > maximumBatch) {
      result.push([])
      bytes = 0
    }
    result.at(-1)!.push(icon)
    bytes += size
  }
  return result
}

/** Reads a file, or says why it is no use as an icon. */
async function readFile(file: File): Promise<IconFile | string> {
  const name = file.name.replace(/\.svg$/i, '').replace(/\p{Cc}/gu, '').trim().slice(0, 120) || 'icon'
  if (file.size > maximumIconBytes) return t('{name}: larger than {maximum} KB.', { name, maximum: maximumIconBytes / 1024 })
  const svg = await file.text()
  try {
    return await isVisible(svg) ? { name, svg } : t('{name}: it has nothing to draw.', { name })
  } catch {
    return t('{name}: it is not a valid SVG.', { name })
  }
}

export function IconsSection({ project: { slug, icons }, onSaved }: {
  project: ViewerProject; onSaved: (project: ViewerProject) => void
}) {
  const [ready, setReady] = useState('')
  const [skipped, setSkipped] = useState<string[]>([])
  const [error, setError] = useState('')
  const ids = icons.map(({ id }) => id).join()

  // All at once: one request for each would exceed the server's limit.
  useEffect(() => {
    if (!ids) return
    const abort = new AbortController()
    void listIcons(slug, abort.signal).then((list) => {
      rememberIcons(list)
      setReady(ids)
    }).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [slug, ids])

  async function remove(id: string) {
    setError('')
    try {
      onSaved(await deleteIcon(slug, id))
    } catch (reason) {
      setError(messageOf(reason))
    }
  }

  return (
    <section>
      <h3>{t('Icons')}</h3>
      <ActionForm label={t('Add icons')} submit={t('Add icons')} resetOnSuccess action={async (data) => {
        setSkipped([])
        setError('')
        const files = await Promise.all((data.getAll('files') as File[]).map(readFile))
        const valid = files.filter((file) => typeof file !== 'string')
        setSkipped(files.filter((file) => typeof file === 'string'))
        if (!valid.length) throw new ApiError(422, t('No icons were added.'))
        if (icons.length + valid.length > maximumIcons) {
          throw new ApiError(422, t('A project can have up to {maximum} icons.', { maximum: maximumIcons }))
        }
        for (const batch of batches(valid)) onSaved(await uploadIcons(slug, batch))
        return valid.length === 1 ? t('1 icon added.') : t('{count} icons added.', { count: valid.length })
      }}>
        <Field label={t('SVG files')} name="files" type="file" accept=".svg,image/svg+xml" multiple
          hint={t('One or more, up to {maximum} KB each. QGIS icons with parameters take the color of the layer.', { maximum: maximumIconBytes / 1024 })} />
      </ActionForm>
      {skipped.length > 0 && <ul className="entries error">{skipped.map((text) => <li key={text}><small>{text}</small></li>)}</ul>}
      {error && <p className="error" role="alert">{error}</p>}
      {icons.length > 0 && (
        <ul className="entries icon-list">
          {icons.map(({ id, name }) => (
            <li key={id} className="member">
              {ready === ids ? <WholeIcon slug={slug} icon={`svg:${id}`} color="#00a2ff" /> : <i className="symbol uploaded" />}
              <span>{name}</span>
              <button type="button" aria-label={t('Delete icon {name}', { name })} onClick={() => void remove(id)}>{t('Delete')}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
