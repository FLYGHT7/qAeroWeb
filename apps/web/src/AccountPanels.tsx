import { useEffect, useState } from 'react'
import type { Account, Role, SessionUser } from '../../../shared/viewer.ts'
import { changePassword, createAccount, listAccounts, login, logout, register, rejectAccount, updateAccount } from './api.ts'
import { ActionForm, EmailField, Field, messageOf, NewPasswordField, Panel, roleNames } from './forms.tsx'
import { CodeForm, TwoFactorForm, TwoFactorSection } from './TwoFactor.tsx'
import { t } from './language.ts'
import { LanguageButton } from './LanguageButton.tsx'

function Register({ onBack }: { onBack: () => void }) {
  const [sent, setSent] = useState(false)
  return (
    <main className="login">
      <div className="glass card">
        <header><h1>{sent ? t('Request sent') : t('Create account')}</h1><LanguageButton /></header>
        {sent ? (
          <p role="status">{t('An Admin will review your account. Once it is approved, sign in with your email and password. If you already had an account, nothing has changed.')}</p>
        ) : (
          <>
            <p>{t('You will be able to create your own maps and view the ones shared with you.')}</p>
            <ActionForm label={t('Create account')} submit={t('Create account')} action={async (data) => {
              await register({ name: String(data.get('name')), email: String(data.get('email')), password: String(data.get('password')) })
              setSent(true)
            }}>
              <Field label={t('Name')} name="name" maxLength={120} autoComplete="name" autoFocus />
              <EmailField autoComplete="username" />
              <NewPasswordField label={t('Password')} />
            </ActionForm>
          </>
        )}
        <button type="button" onClick={onBack}>{t('Back to sign in')}</button>
      </div>
    </main>
  )
}

export function Login({ onLogin, onBack }: { onLogin: (user: SessionUser) => void; onBack: () => void }) {
  const [registering, setRegistering] = useState(false)
  if (registering) return <Register onBack={() => setRegistering(false)} />
  return (
    <main className="login">
      <div className="glass card">
        <header><h1>FLYGHT7 · {t('Web viewer')}</h1><LanguageButton /></header>
        <p>{t('Sign in to see your maps.')}</p>
        <ActionForm label={t('Sign in')} submit={t('Sign in')} action={async (data) => {
          onLogin((await login(String(data.get('email')), String(data.get('password')))).user)
        }}>
          <EmailField autoComplete="username" autoFocus enterKeyHint="next" />
          <Field label={t('Password')} name="password" type="password" autoComplete="current-password" enterKeyHint="go" />
        </ActionForm>
        <button type="button" onClick={() => setRegistering(true)}>{t('Create account')}</button>
        <button type="button" onClick={onBack}>{t('Back to the map')}</button>
      </div>
    </main>
  )
}

const steps = {
  code: 'Two-step verification', password: 'Create your password', setup: 'Protect your account',
} as const

/** Lo que falta después de la contraseña: el código, una contraseña propia o configurar la verificación. */
export function FinishLogin({ user, step, onVerified, onDone, onLogout }: {
  user: SessionUser; step: keyof typeof steps
  onVerified: (user: SessionUser) => void; onDone: () => void; onLogout: () => void
}) {
  const [error, setError] = useState('')
  return (
    <main className="login">
      <div className="glass card">
        <header><h1>{t(steps[step])}</h1><LanguageButton /></header>
        {step === 'code' && <CodeForm onVerified={onVerified} />}
        {step === 'password' && (
          <>
            <p>{t('Hello, {name}. You signed in with a temporary password. Change it to see your maps.', { name: user.name })}</p>
            <ActionForm label={t('Create password')} submit={t('Save and continue')} action={async (data) => {
              await changePassword(String(data.get('current')), String(data.get('password')))
              onDone()
            }}>
              <Field label={t('Temporary password')} name="current" type="password" autoComplete="current-password" autoFocus />
              <NewPasswordField label={t('New password')} />
            </ActionForm>
          </>
        )}
        {step === 'setup' && (
          <>
            <p>{t('Your account can change maps, so it asks for a code from your phone as well as your password.')}</p>
            <TwoFactorForm onDone={onDone} />
          </>
        )}
        <button type="button" onClick={() => void logout().then(onLogout, (reason) => setError(messageOf(reason)))}>{t('Sign out')}</button>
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
    <Panel id="account" title={t('Account')} onClose={onClose}>
      <p><strong>{user.name}</strong><br />{roleNames[user.role]}</p>
      <div className="row">
        {user.role === 'admin' && <button type="button" onClick={onOpenUsers}>{t('Users')}</button>}
        <button type="button" onClick={() => void logout().then(onLogout, (reason) => setError(messageOf(reason)))}>{t('Sign out')}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <TwoFactorSection user={user} />
      <section>
        <h3>{t('Change password')}</h3>
        <ActionForm label={t('Change password')} submit={t('Change password')} resetOnSuccess action={async (data) => {
          await changePassword(String(data.get('current')), String(data.get('password')))
          return t('Password changed. Your other sessions were signed out.')
        }}>
          <Field label={t('Current password')} name="current" type="password" autoComplete="current-password" />
          <NewPasswordField label={t('New password')} />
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
      <h3>{t('Requests')}</h3>
      <p>{t('Nobody has verified these emails. Approve only people you know.')}</p>
      <ul className="entries">
        {accounts.map((account) => (
          <li key={account.id}>
            <span>{account.name}<small>{account.email}</small></span>
            <div className="row">
              <button type="button" className="primary" disabled={busy} aria-label={t('Approve {name}', { name: account.name })}
                onClick={() => void run(async () => onApproved(await updateAccount(account.id, { active: true })))}>{t('Approve')}</button>
              <button type="button" disabled={busy} aria-label={t('Reject {name}', { name: account.name })}
                onClick={() => void run(async () => { await rejectAccount(account.id); onRejected(account.id) })}>{t('Reject')}</button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}

const RoleField = ({ value }: { value: Role }) => (
  <label className="field">{t('Role')}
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
    <Panel id="users" title={t('Users')} onClose={onClose}>
      {error && <p className="error" role="alert">{error}</p>}
      {!error && !accounts && <p role="status">{t('Loading accounts…')}</p>}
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
                <small>{account.active ? roleNames[account.role] : t('Deactivated')}</small>
              </summary>
              <ActionForm label={t('Edit {name}', { name: account.name })} submit={t('Save account')} action={async (data, form) => {
                const role = data.get('role') as Role
                const active = data.has('active')
                const password = String(data.get('password'))
                const changes = {
                  ...(role !== account.role && { role }),
                  ...(active !== account.active && { active }),
                  ...(password && { password }),
                  ...(data.has('reset') && { resetTwoFactor: true as const }),
                }
                if (!Object.keys(changes).length) return t('Nothing to change.')
                const saved = await updateAccount(account.id, changes)
                form.querySelector<HTMLInputElement>('[name=password]')!.value = ''
                replace(saved)
                if (account.id === user.id) onOwnChange()
                return t('Account saved.')
              }}>
                <RoleField value={account.role} />
                <label className="check"><input type="checkbox" name="active" defaultChecked={account.active} />{t('Active account')}</label>
                <NewPasswordField label={t('New temporary password (optional)')} required={false} />
                {account.twoFactor && account.id !== user.id && (
                  <label className="check"><input type="checkbox" name="reset" />{t('Reset their two-step verification')}</label>
                )}
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>
      <section>
        <h3>{t('Create account')}</h3>
        <ActionForm label={t('Create account')} submit={t('Create account')} resetOnSuccess action={async (data) => {
          const created = await createAccount({
            name: String(data.get('name')), email: String(data.get('email')),
            role: data.get('role') as Role, password: String(data.get('password')),
          })
          setAccounts((current) => [...current ?? [], created])
          return t('Account for {name} created. Give them the temporary password: they will have to change it when they sign in.', { name: created.name })
        }}>
          <Field label={t('Name')} name="name" maxLength={120} autoComplete="off" />
          <EmailField autoComplete="off" />
          <RoleField value="viewer" />
          <NewPasswordField label={t('Temporary password')} />
        </ActionForm>
      </section>
    </Panel>
  )
}
