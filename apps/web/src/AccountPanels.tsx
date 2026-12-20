import { useEffect, useState } from 'react'
import type { Account, Role, SessionUser } from '../../../shared/viewer.ts'
import { changePassword, createAccount, listAccounts, login, logout, register, rejectAccount, updateAccount } from './api.ts'
import { ActionForm, EmailField, Field, messageOf, NewPasswordField, Panel, roleNames } from './forms.tsx'
import { CodeForm, TwoFactorForm, TwoFactorSection } from './TwoFactor.tsx'

function Register({ onBack }: { onBack: () => void }) {
  const [sent, setSent] = useState(false)
  return (
    <main className="login">
      <div className="glass card">
        <h1>{sent ? 'Solicitud enviada' : 'Crear cuenta'}</h1>
        {sent ? (
          <p role="status">Un Admin revisará tu cuenta. Cuando la apruebe, entra con tu correo y tu contraseña. Si ya tenías cuenta, sigue igual que antes.</p>
        ) : (
          <>
            <p>Podrás crear tus propios mapas y ver los que te compartan.</p>
            <ActionForm label="Crear cuenta" submit="Crear cuenta" action={async (data) => {
              await register({ name: String(data.get('name')), email: String(data.get('email')), password: String(data.get('password')) })
              setSent(true)
            }}>
              <Field label="Nombre" name="name" maxLength={120} autoComplete="name" autoFocus />
              <EmailField autoComplete="username" />
              <NewPasswordField label="Contraseña" />
            </ActionForm>
          </>
        )}
        <button type="button" onClick={onBack}>Volver a iniciar sesión</button>
      </div>
    </main>
  )
}

export function Login({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [registering, setRegistering] = useState(false)
  if (registering) return <Register onBack={() => setRegistering(false)} />
  return (
    <main className="login">
      <div className="glass card">
        <h1>FLYGHT7 · Visor web</h1>
        <p>Inicia sesión para ver tus mapas.</p>
        <ActionForm label="Iniciar sesión" submit="Iniciar sesión" action={async (data) => {
          onLogin((await login(String(data.get('email')), String(data.get('password')))).user)
        }}>
          <EmailField autoComplete="username" autoFocus enterKeyHint="next" />
          <Field label="Contraseña" name="password" type="password" autoComplete="current-password" enterKeyHint="go" />
        </ActionForm>
        <button type="button" onClick={() => setRegistering(true)}>Crear cuenta</button>
      </div>
    </main>
  )
}

const steps = {
  code: 'Verificación en dos pasos', password: 'Crea tu contraseña', setup: 'Protege tu cuenta',
}

/** Lo que falta después de la contraseña: el código, una contraseña propia o configurar la verificación. */
export function FinishLogin({ user, step, onVerified, onDone, onLogout }: {
  user: SessionUser; step: keyof typeof steps
  onVerified: (user: SessionUser) => void; onDone: () => void; onLogout: () => void
}) {
  const [error, setError] = useState('')
  return (
    <main className="login">
      <div className="glass card">
        <h1>{steps[step]}</h1>
        {step === 'code' && <CodeForm onVerified={onVerified} />}
        {step === 'password' && (
          <>
            <p>Hola, {user.name}. Entraste con una contraseña temporal. Cámbiala para ver tus mapas.</p>
            <ActionForm label="Crear contraseña" submit="Guardar y continuar" action={async (data) => {
              await changePassword(String(data.get('current')), String(data.get('password')))
              onDone()
            }}>
              <Field label="Contraseña temporal" name="current" type="password" autoComplete="current-password" autoFocus />
              <NewPasswordField label="Contraseña nueva" />
            </ActionForm>
          </>
        )}
        {step === 'setup' && (
          <>
            <p>Tu cuenta puede cambiar mapas, así que además de la contraseña pide un código de tu teléfono.</p>
            <TwoFactorForm onDone={onDone} />
          </>
        )}
        <button type="button" onClick={() => void logout().then(onLogout, (reason) => setError(messageOf(reason)))}>Cerrar sesión</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  )
}

export function AccountPanel({ user, onClose, onLogout, onOpenUsers }: {
  user: SessionUser; onClose: () => void; onLogout: () => void; onOpenUsers: () => void
}) {
  const [error, setError] = useState('')
  return (
    <Panel id="account" title="Cuenta" onClose={onClose}>
      <p><strong>{user.name}</strong><br />{roleNames[user.role]}</p>
      <div className="row">
        {user.role === 'admin' && <button type="button" onClick={onOpenUsers}>Usuarios</button>}
        <button type="button" onClick={() => void logout().then(onLogout, (reason) => setError(messageOf(reason)))}>Cerrar sesión</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <TwoFactorSection user={user} />
      <section>
        <h3>Cambiar contraseña</h3>
        <ActionForm label="Cambiar contraseña" submit="Cambiar contraseña" resetOnSuccess action={async (data) => {
          await changePassword(String(data.get('current')), String(data.get('password')))
          return 'Contraseña cambiada. Se cerraron tus otras sesiones.'
        }}>
          <Field label="Contraseña actual" name="current" type="password" autoComplete="current-password" />
          <NewPasswordField label="Contraseña nueva" />
        </ActionForm>
      </section>
    </Panel>
  )
}

function Requests({ accounts, onApproved, onRejected }: {
  accounts: Account[]; onApproved: (account: Account) => void; onRejected: (id: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h3>Solicitudes</h3>
      <p>Nadie ha comprobado estos correos. Aprueba solo a quien conozcas.</p>
      <ul className="entries">
        {accounts.map((account) => (
          <li key={account.id}>
            <span>{account.name}<small>{account.email}</small></span>
            <div className="row">
              <button type="button" className="primary" disabled={busy} aria-label={`Aprobar a ${account.name}`}
                onClick={() => void run(async () => onApproved(await updateAccount(account.id, { active: true })))}>Aprobar</button>
              <button type="button" disabled={busy} aria-label={`Rechazar a ${account.name}`}
                onClick={() => void run(async () => { await rejectAccount(account.id); onRejected(account.id) })}>Rechazar</button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}

const RoleField = ({ value }: { value: Role }) => (
  <label className="field">Rol
    <select name="role" defaultValue={value}>
      {Object.entries(roleNames).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
    </select>
  </label>
)

export function UsersPanel({ user, onClose, onOwnChange }: {
  user: SessionUser; onClose: () => void; onOwnChange: () => void
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState('')

  const requests = accounts?.filter(({ requested }) => requested) ?? []
  const replace = (saved: Account) => setAccounts((current) => current!.map((entry) => entry.id === saved.id ? saved : entry))

  useEffect(() => {
    const abort = new AbortController()
    void listAccounts(abort.signal).then(setAccounts).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [])

  return (
    <Panel id="users" title="Usuarios" onClose={onClose}>
      {error && <p className="error" role="alert">{error}</p>}
      {!error && !accounts && <p role="status">Cargando cuentas…</p>}
      {requests.length > 0 && (
        <Requests accounts={requests} onApproved={replace}
          onRejected={(id) => setAccounts((current) => current!.filter((entry) => entry.id !== id))} />
      )}
      <ul className="entries">
        {accounts?.filter(({ requested }) => !requested).map((account) => (
          <li key={account.id}>
            <details>
              <summary>
                <span>{account.name}<small>{account.email}</small></span>
                <small>{account.active ? roleNames[account.role] : 'Desactivada'}</small>
              </summary>
              <ActionForm label={`Editar ${account.name}`} submit="Guardar cuenta" action={async (data, form) => {
                const role = data.get('role') as Role
                const active = data.has('active')
                const password = String(data.get('password'))
                const changes = {
                  ...(role !== account.role && { role }),
                  ...(active !== account.active && { active }),
                  ...(password && { password }),
                  ...(data.has('reset') && { resetTwoFactor: true as const }),
                }
                if (!Object.keys(changes).length) return 'No hay cambios.'
                const saved = await updateAccount(account.id, changes)
                form.querySelector<HTMLInputElement>('[name=password]')!.value = ''
                replace(saved)
                if (account.id === user.id) onOwnChange()
                return 'Cuenta guardada.'
              }}>
                <RoleField value={account.role} />
                <label className="check"><input type="checkbox" name="active" defaultChecked={account.active} />Cuenta activa</label>
                <NewPasswordField label="Contraseña temporal nueva (opcional)" required={false} />
                {account.twoFactor && account.id !== user.id && (
                  <label className="check"><input type="checkbox" name="reset" />Restablecer su verificación en dos pasos</label>
                )}
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>
      <section>
        <h3>Crear cuenta</h3>
        <ActionForm label="Crear cuenta" submit="Crear cuenta" resetOnSuccess action={async (data) => {
          const created = await createAccount({
            name: String(data.get('name')), email: String(data.get('email')),
            role: data.get('role') as Role, password: String(data.get('password')),
          })
          setAccounts((current) => [...current ?? [], created])
          return `Cuenta de ${created.name} creada. Entrégale la contraseña temporal: tendrá que cambiarla al entrar.`
        }}>
          <Field label="Nombre" name="name" maxLength={120} autoComplete="off" />
          <EmailField autoComplete="off" />
          <RoleField value="viewer" />
          <NewPasswordField label="Contraseña temporal" />
        </ActionForm>
      </section>
    </Panel>
  )
}
