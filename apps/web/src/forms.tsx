import { useId, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import type { Role } from '../../../shared/viewer.ts'

export const roleNames: Record<Role, string> = { admin: 'Admin', web_editor: 'WebEditor', viewer: 'Viewer' }

export const messageOf = (error: unknown) =>
  error instanceof Error && error.name !== 'TypeError' ? error.message : 'No hay conexión con la API del visor.'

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
  <Field label="Correo" name="email" type="email" maxLength={254} autoCapitalize="none" spellCheck={false} {...props} />
)

export const NewPasswordField = ({ label, required = true }: { label: string; required?: boolean }) => (
  <Field
    label={label} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128}
    required={required} hint="Al menos 12 caracteres."
  />
)

interface FormProps {
  label: string
  submit: string
  children: ReactNode
  /** Devuelve el mensaje que se muestra al terminar. */
  action: (data: FormData, form: HTMLFormElement) => Promise<string | void>
  resetOnSuccess?: boolean
}

/** Formulario con envío único y resultado anunciado. */
export function ActionForm({ label, submit, children, action, resetOnSuccess }: FormProps) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ error: boolean; text: string } | null>(null)

  return (
    <form
      aria-label={label} method="post"
      onInput={() => setResult(null)}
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
      {children}
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Un momento…' : submit}</button>
      <p className={result?.error ? 'result error' : 'result'} role="status">{result?.text}</p>
    </form>
  )
}

export function Panel({ id, title, onClose, children }: {
  id: string; title: string; onClose: () => void; children: ReactNode
}) {
  return (
    <aside className="glass panel" id={id} aria-label={title} tabIndex={-1}>
      <header><h2>{title}</h2><button type="button" onClick={onClose}>Cerrar</button></header>
      <div className="panel-body">{children}</div>
    </aside>
  )
}
