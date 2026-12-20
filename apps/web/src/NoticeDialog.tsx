import { useEffect, useRef } from 'react'
import { t } from './language.ts'

const prefix = 'aviso:'
const keyOf = (userId: string | undefined, slug: string) => `${prefix}${userId ?? ''}:${slug}`

/** Guarda el texto leído: si el aviso cambia, vuelve a mostrarse. */
export const wasRead = (userId: string | undefined, slug: string, notice: string) => sessionStorage.getItem(keyOf(userId, slug)) === notice
export const markRead = (userId: string | undefined, slug: string, notice: string) => sessionStorage.setItem(keyOf(userId, slug), notice)

/** Al iniciar sesión, los avisos se muestran otra vez. */
export function forgetNotices() {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key)
}

export function NoticeDialog({ project, notice, onClose }: { project: string; notice: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return (
    <dialog ref={dialog} className="glass notice-dialog" aria-labelledby="notice-title" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <h2 id="notice-title">{t('Notice')} · {project}</h2>
      <p>{notice}</p>
      <button type="button" className="primary" autoFocus onClick={onClose}>{t('Got it')}</button>
    </dialog>
  )
}
