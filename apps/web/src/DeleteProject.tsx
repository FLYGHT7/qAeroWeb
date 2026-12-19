import { useRef, useState } from 'react'
import type { ViewerProject } from '../../../shared/viewer.ts'
import { deleteProject } from './api.ts'
import { messageOf } from './forms.tsx'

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
      <h3>Eliminar proyecto</h3>
      <p>Se borra para todas las personas que tienen acceso.</p>
      <div><button type="button" className="danger" onClick={() => { setError(''); dialog.current?.showModal() }}>Eliminar proyecto…</button></div>
      <dialog ref={dialog} className="glass notice-dialog" aria-labelledby="delete-title" aria-describedby="delete-text"
        onCancel={(event) => { if (busy) event.preventDefault() }}>
        <h2 id="delete-title">¿Eliminar «{project.name}»?</h2>
        <p id="delete-text">
          Se borrarán {count === 1 ? 'su capa' : `sus ${count} capas`}, los archivos originales y los accesos compartidos. No se puede deshacer.
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Un momento…' : 'Eliminar'}</button>
        </div>
      </dialog>
    </section>
  )
}
