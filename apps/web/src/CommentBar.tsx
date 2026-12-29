import { useEffect } from 'react'
import { t } from './language.ts'

/** Asks for the place of a new comment. */
export function CommentBar({ onCenter, onCancel }: { onCenter: () => void; onCancel: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className="glass ruler" role="group" aria-label={t('New comment')}>
      <p role="status">{t('Click the map where the comment goes.')}</p>
      <div className="row">
        {/* The button that opened this bar is gone: the keyboard continues here. */}
        <button type="button" autoFocus onClick={onCenter}>{t('Use the center of the map')}</button>
        <button type="button" onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </div>
  )
}
