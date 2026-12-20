import { useRef, useState } from 'react'
import type { ViewerProject } from '../../../shared/viewer.ts'
import { deleteProject } from './api.ts'
import { messageOf } from './forms.tsx'
import { t } from './language.ts'

export function DeleteProject({ project, onDeleted }: { project: ViewerProject; onDeleted: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const count = project.layers.length

  async function remove() {
    setBusy(true)
    setError('')
    try {
      await deleteProject(project.slug)
      onDeleted()
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return (
    <section>
      <h3>{t('Delete project')}</h3>
      <p>{t('It is deleted for everyone who has access.')}</p>
      <div><button type="button" className="danger" onClick={() => { setError(''); dialog.current?.showModal() }}>{t('Delete project…')}</button></div>
      <dialog ref={dialog} className="glass notice-dialog" aria-labelledby="delete-title" aria-describedby="delete-text"
        onCancel={(event) => { if (busy) event.preventDefault() }}>
        <h2 id="delete-title">{t('Delete “{name}”?', { name: project.name })}</h2>
        <p id="delete-text">
          {count === 1 ? t('Its layer, the original files and the shared access will be deleted. This cannot be undone.')
            : t('Its {count} layers, the original files and the shared access will be deleted. This cannot be undone.', { count })}
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>{t('Cancel')}</button>
          <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{busy ? t('One moment…') : t('Delete')}</button>
        </div>
      </dialog>
    </section>
  )
}
