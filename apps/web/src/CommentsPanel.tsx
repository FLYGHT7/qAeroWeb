import { useEffect, useState } from 'react'
import { maximumCommentText } from '../../../shared/viewer.ts'
import type { Comment } from '../../../shared/viewer.ts'
import { addComment, ApiError, deleteComment, updateComment } from './api.ts'
import type { CommentAuthor, CommentDraft } from './comments.ts'
import { ActionForm, messageOf, Panel } from './forms.tsx'
import { formatDate, formatNumber, t } from './language.ts'

const TextField = (props: { optional: boolean; value?: string; defaultValue?: string; onChange?: (text: string) => void }) => (
  <label className="field">{props.optional ? t('Comment (optional)') : t('Comment')}
    <textarea name="text" rows={4} required={!props.optional} autoFocus maxLength={maximumCommentText} value={props.value} defaultValue={props.defaultValue}
      onChange={props.onChange && ((event) => props.onChange!(event.currentTarget.value))} />
  </label>
)

const focusPanel = () => document.getElementById('comments')?.focus({ preventScroll: true })

export function CommentsPanel({ slug, userId, canDeleteAll, comments, authors, hidden, onShowAuthor, error, onReload, draft, onDraft, onStart, chosen, onChoose, onClose }: {
  slug: string; userId: string; canDeleteAll: boolean
  /** The ones of the visible authors, from oldest to newest and with their color. */
  comments: readonly (Comment & { color: string })[]; error: string; onReload: () => Promise<void>
  authors: readonly CommentAuthor[]; hidden: ReadonlySet<string>; onShowAuthor: (id: string, show: boolean) => void
  draft: CommentDraft | null; onDraft: (draft: CommentDraft | null) => void; onStart: (draft: CommentDraft) => void
  chosen: string | null; onChoose: (comment: Comment) => void; onClose: () => void
}) {
  const [editing, setEditing] = useState('')
  const [failure, setFailure] = useState('')

  // Shows what the others have written since the project opened.
  useEffect(() => { void onReload() }, [onReload])

  useEffect(() => {
    // After clicking a comment on the map, the keyboard and screen readers move to it.
    if (chosen) document.getElementById(`comment-${chosen}`)?.focus()
  }, [chosen])

  async function remove(id: string) {
    if (!window.confirm(t('Delete this comment? It cannot be brought back.'))) return
    setFailure('')
    try {
      await deleteComment(slug, id).catch((reason) => {
        // Somebody else already deleted it.
        if (!(reason instanceof ApiError && reason.status === 404)) throw reason
      })
      await onReload()
      focusPanel()
    } catch (reason) {
      setFailure(messageOf(reason))
    }
  }

  return (
    <Panel id="comments" title={t('Comments')} onClose={onClose}>
      {draft?.step === 'write' ? (
        <div className="comment-form">
          <ActionForm label={t('New comment')} submit={t('Save comment')} action={async () => {
            await addComment(slug, draft.geometry, draft.text)
            await onReload()
            onDraft(null)
            focusPanel()
          }}>
            <TextField optional={draft.geometry.type !== 'Point'} value={draft.text} onChange={(text) => onDraft({ ...draft, text })} />
          </ActionForm>
          <button type="button" onClick={() => { onDraft(null); focusPanel() }}>{t('Cancel')}</button>
        </div>
      ) : !draft && (
        <div className="row">
          <button type="button" className="primary" onClick={() => onStart({ step: 'place' })}>{t('Add comment')}</button>
          <button type="button" onClick={() => onStart({ step: 'sketch', strokes: [], full: false })}>{t('Draw')}</button>
        </div>
      )}
      <p className="hint">{t('They are seen by whoever can comment on this project.')}</p>
      {(failure || error) && <p className="error" role="alert">{failure || error}</p>}
      {authors.length === 0 && !error && <p>{t('No comments yet.')}</p>}
      {authors.length > 0 && (
        <fieldset className="comment-authors">
          <legend>{t('Show the comments of')}</legend>
          {authors.map(({ id, name, color, comments: count }) => (
            <label key={id} className="check">
              <input type="checkbox" checked={!hidden.has(id)} onChange={(event) => onShowAuthor(id, event.currentTarget.checked)} />
              <i className="swatch" style={{ background: color }} aria-hidden="true" /> {name} ({formatNumber(count)})
            </label>
          ))}
        </fieldset>
      )}
      <ul className="entries comment-list">
        {[...comments].reverse().map((comment) => {
          const { id, author, text, geometry, color, createdAt, editedAt } = comment
          return (
            <li key={id}>
              <button type="button" id={`comment-${id}`} className="comment" aria-pressed={id === chosen} onClick={() => onChoose(comment)}>
                <span><i className="swatch" style={{ background: color }} aria-hidden="true" /> {author.name}</span>
                <small>{formatDate(createdAt)}{editedAt && ` · ${t('edited')}`}</small>
                {editing !== id && <span className="comment-text">{text || t('Sketch without text')}</span>}
              </button>
              {editing === id ? (
                <div className="comment-form">
                  <ActionForm label={t('Edit comment')} submit={t('Save comment')} action={async (data) => {
                    await updateComment(slug, id, String(data.get('text')))
                    await onReload()
                    setEditing('')
                    focusPanel()
                  }}>
                    <TextField optional={geometry.type !== 'Point'} defaultValue={text} />
                  </ActionForm>
                  <button type="button" onClick={() => { setEditing(''); focusPanel() }}>{t('Cancel')}</button>
                </div>
              ) : (author.id === userId || canDeleteAll) && (
                <div className="row">
                  {author.id === userId && <button type="button" onClick={() => setEditing(id)}>{t('Edit')}</button>}
                  <button type="button" onClick={() => void remove(id)}>{t('Delete')}</button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
