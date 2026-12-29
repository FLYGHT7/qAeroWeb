import { useEffect } from 'react'
import type { CommentDraft } from './comments.ts'
import { t } from './language.ts'

/** Asks for the place of a new comment, or for its drawing. */
export function CommentBar({ draft, onDraft, onCenter, onCancel }: {
  draft: Exclude<CommentDraft, { step: 'write' }>; onDraft: (draft: CommentDraft) => void; onCenter: () => void; onCancel: () => void
}) {
  const strokes = draft.step === 'sketch' ? draft.strokes : []
  const drawn = strokes.length > 0
  useEffect(() => {
    // A key does not throw away a drawing.
    if (drawn) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawn, onCancel])

  return (
    <div className="glass ruler" role="group" aria-label={t('New comment')}>
      <p role="status">
        {draft.step === 'place' ? t('Click the map where the comment goes.')
          : draft.full ? t('The sketch is full: the last stroke was not added. Save it and start another one.')
            : t('Drag on the map to draw. The wheel or two fingers still zoom.')}
      </p>
      <div className="row">
        {/* The button that opened this bar is gone: the keyboard continues here. */}
        {draft.step === 'place' && <button type="button" autoFocus onClick={onCenter}>{t('Use the center of the map')}</button>}
        {draft.step === 'sketch' && drawn && (
          <>
            <button type="button" className="primary" onClick={() => onDraft({ step: 'write', geometry: { type: 'MultiLineString', coordinates: strokes }, text: '' })}>{t('Done')}</button>
            <button type="button" onClick={() => onDraft({ step: 'sketch', strokes: strokes.slice(0, -1), full: false })}>{t('Undo')}</button>
          </>
        )}
        <button type="button" autoFocus={draft.step === 'sketch'} onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </div>
  )
}
