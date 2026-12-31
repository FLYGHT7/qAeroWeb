import { useEffect, useId, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import type { Role } from '../../../shared/viewer.ts'
import { t } from './language.ts'

export const roleNames: Record<Role, string> = { admin: 'Admin', web_editor: 'WebEditor', commentator: 'Commentator', viewer: 'Viewer' }

export const messageOf = (error: unknown) =>
  error instanceof Error && error.name !== 'TypeError' ? error.message : t('The viewer API cannot be reached.')

export function Field({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<'input'>) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} required aria-describedby={hint && `${id}-hint`} {...input} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  )
}

export const EmailField = (props: Partial<ComponentProps<typeof Field>>) => (
  <Field label={t('Email')} name="email" type="email" maxLength={254} autoCapitalize="none" spellCheck={false} {...props} />
)

/** Asks for the new password twice. The form is not sent until both match, and only sends the first one. */
export function NewPasswordFields({ label }: { label: string }) {
  const password = useRef<HTMLInputElement>(null)
  const repeated = useRef<HTMLInputElement>(null)
  function compare() {
    if (!password.current || !repeated.current) return
    repeated.current.setCustomValidity(password.current.value === repeated.current.value ? '' : t('The passwords do not match.'))
  }
  const input = { type: 'password', autoComplete: 'new-password', maxLength: 128, onInput: compare }
  return (
    <>
      <Field ref={password} label={label} name="password" minLength={12} hint={t('At least 12 characters.')} {...input} />
      <Field ref={repeated} label={t('Repeat the password')} {...input} />
    </>
  )
}

interface FormProps {
  label: string
  /** Without it, the button is outside the form and names it by its `id`. The result is then shown above the fields. */
  submit?: string
  /** The form is sent without the button. It only appears while sending, and to try again after an error. */
  automatic?: boolean
  id?: string
  children: ReactNode
  /** Returns the message to show when done. */
  action: (data: FormData, form: HTMLFormElement) => Promise<string | void>
  resetOnSuccess?: boolean
  onEdit?: () => void
}

/** Form that submits once and announces its result. */
export function ActionForm({ label, submit, automatic, id, children, action, resetOnSuccess, onEdit }: FormProps) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ error: boolean; text: string } | null>(null)
  const message = useRef<HTMLParagraphElement>(null)
  const status = <p ref={message} className={result?.error ? 'result error' : 'result'} role="status">{result?.text}</p>

  // The button may be far from the form, and the form scrolled out of view.
  useEffect(() => {
    if (!submit && result?.error) message.current?.scrollIntoView({ block: 'center' })
  }, [submit, result])

  return (
    <form
      id={id} aria-label={label} method="post"
      onInput={() => { setResult(null); onEdit?.() }}
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        if (busy) return
        setBusy(true)
        setResult(null)
        try {
          const text = await action(new FormData(form), form)
          if (resetOnSuccess) form.reset()
          if (text) setResult({ error: false, text })
        } catch (error) {
          setResult({ error: true, text: messageOf(error) })
        } finally {
          setBusy(false)
        }
      }}
    >
      {!submit && status}
      {children}
      {submit && (!automatic || busy || result?.error) && <button type="submit" className="primary" disabled={busy}>{busy ? t('One moment…') : submit}</button>}
      {submit && status}
    </form>
  )
}

export function Panel({ id, title, action, onClose, children }: {
  id: string; title: string; /** A button beside Close. */ action?: ReactNode; onClose: () => void; children: ReactNode
}) {
  return (
    <aside className="glass panel" id={id} aria-label={title} tabIndex={-1}>
      <header><h2>{title}</h2>{action}<button type="button" onClick={onClose}>{t('Close')}</button></header>
      <div className="panel-body">{children}</div>
    </aside>
  )
}
