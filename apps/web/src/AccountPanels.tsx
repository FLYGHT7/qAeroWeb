import { useEffect, useState } from 'react'
import type { Account, Role, SessionUser } from '../../../shared/viewer.ts'
import { changePassword, createAccount, listAccounts, login, logout, updateAccount } from './api.ts'
import { ActionForm, EmailField, Field, messageOf, NewPasswordField, Panel, roleNames } from './forms.tsx'

export function Login({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  return (
    <main className="login">
      <div className="glass card">
        <h1>Fligh7 · Visor web</h1>
        <p>Inicia sesión para ver tus mapas.</p>
        <ActionForm label="Iniciar sesión" submit="Iniciar sesión" action={async (data) => {
          onLogin((await login(String(data.get('email')), String(data.get('password')))).user)
        }}>
          <EmailField autoComplete="username" autoFocus enterKeyHint="next" />
          <Field label="Contraseña" name="password" type="password" autoComplete="current-password" enterKeyHint="go" />
        </ActionForm>
      </div>
    </main>
  )
}

/** Quien entra con la contraseña que le dio un Admin pone aquí la suya antes de ver nada más. */
export function TemporaryPassword({ user, onChanged, onLogout }: {
  user: SessionUser; onChanged: () => void; onLogout: () => void
}) {
  const [error, setError] = useState('')
  return (
    <main className="login">
      <div className="glass card">
        <h1>Crea tu contraseña</h1>
        <p>Hola, {user.name}. Entraste con una contraseña temporal. Cámbiala para ver tus mapas.</p>
        <ActionForm label="Crear contraseña" submit="Guardar y continuar" action={async (data) => {
          await changePassword(String(data.get('current')), String(data.get('password')))
          onChanged()
        }}>
          <Field label="Contraseña temporal" name="current" type="password" autoComplete="current-password" autoFocus />
          <NewPasswordField label="Contraseña nueva" />
        </ActionForm>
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
      <ul className="entries">
        {accounts?.map((account) => (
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
                }
                if (!Object.keys(changes).length) return 'No hay cambios.'
                const saved = await updateAccount(account.id, changes)
                form.querySelector<HTMLInputElement>('[name=password]')!.value = ''
                setAccounts((current) => current!.map((entry) => entry.id === saved.id ? saved : entry))
                if (account.id === user.id) onOwnChange()
                return 'Cuenta guardada.'
              }}>
                <RoleField value={account.role} />
                <label className="check"><input type="checkbox" name="active" defaultChecked={account.active} />Cuenta activa</label>
                <NewPasswordField label="Contraseña temporal nueva (opcional)" required={false} />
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
