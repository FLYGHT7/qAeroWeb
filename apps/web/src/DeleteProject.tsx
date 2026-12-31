import { useRef, useState } from 'react'
import { recycleBinDays } from '../../../shared/viewer.ts'
import type { ViewerProject } from '../../../shared/viewer.ts'
import { deleteProject } from './api.ts'
import { messageOf } from './forms.tsx'
import { t } from './language.ts'

export function DeleteProject({ project, onDeleted }: { project: ViewerProject; onDeleted: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
      <p>{t('It goes to the recycle bin, for everyone who has access.')}</p>
      <div><button type="button" className="danger" onClick={() => { setError(''); dialog.current?.showModal() }}>{t('Delete project…')}</button></div>
      <dialog ref={dialog} className="glass notice-dialog" aria-labelledby="delete-title" aria-describedby="delete-text"
        onCancel={(event) => { if (busy) event.preventDefault() }}>
        <h2 id="delete-title">{t('Delete “{name}”?', { name: project.name })}</h2>
        <p id="delete-text">
          {t('Nobody will be able to open it. For {days} days you can restore it in New → Recycle bin. After that, its layers and original files are deleted for good.', { days: recycleBinDays })}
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
