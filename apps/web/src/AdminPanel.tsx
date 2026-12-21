import { useEffect, useId, useRef, useState } from 'react'
import type { Account, AdminOverview, Role, SessionUser } from '../../../shared/viewer.ts'
import { createAccount, getAdminOverview, rejectAccount, resetAccountPassword, updateAccount } from './api.ts'
import { ActionForm, EmailField, Field, messageOf, Panel, roleNames } from './forms.tsx'
import { formatNumber, t } from './language.ts'

interface IssuedPassword {
  email: string
  password: string
}

function DashboardStats({ accounts, projects, publicProjects, layers }: AdminOverview) {
  const active = accounts.filter(({ active }) => active)
  const verified = active.filter(({ twoFactor }) => twoFactor).length
  const stats = [
    { label: t('Active users'), count: active.length, detail: t('{count} with 2FA', { count: formatNumber(verified) }) },
    { label: t('Pending requests'), count: accounts.filter(({ requested }) => requested).length },
    { label: t('Projects'), count: projects, detail: t('{count} public', { count: formatNumber(publicProjects) }) },
    { label: t('Layers'), count: layers },
  ]
  return (
    <dl className="admin-stats" aria-label={t('Statistics')}>
      {stats.map(({ label, count, detail }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatNumber(count)}</dd>
          {detail && <dd className="hint">{detail}</dd>}
        </div>
      ))}
    </dl>
  )
}

function RoleFields({ initialRole, requireTwoFactor }: { initialRole: Role; requireTwoFactor: boolean }) {
  const [role, setRole] = useState(initialRole)
  const roleId = useId()
  return (
    <>
      <div className="field">
        <label htmlFor={roleId}>{t('Role')}</label>
        <select id={roleId} name="role" value={role} onChange={(event) => setRole(event.currentTarget.value as Role)}>
          {Object.entries(roleNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </div>
      {role === 'viewer'
        ? <label className="check"><input type="checkbox" name="requireTwoFactor" defaultChecked={requireTwoFactor} />{t('Require two-step verification')}</label>
        : <p className="hint">{t('This role requires two-step verification.')}</p>}
    </>
  )
}

function PasswordNotice({ issued, onDismiss }: { issued: IssuedPassword; onDismiss: () => void }) {
  const [message, setMessage] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.password)
      setMessage(t('Copied.'))
    } catch {
      setMessage(t('Could not copy the password. Select and copy it manually.'))
    }
  }

  return (
    <section className="admin-password">
      <h3 ref={heading} tabIndex={-1}>{t('Temporary password')}</h3>
      <p>{issued.email}</p>
      <p>{t('Copy it before closing. It works for one sign-in, and the user must set a new password to continue.')}</p>
      <Field label={t('Temporary password')} value={issued.password} readOnly required={false}
        autoComplete="off" spellCheck={false} onFocus={(event) => event.currentTarget.select()} />
      <div className="row">
        <button type="button" className="primary" onClick={() => void copy()}>{t('Copy')}</button>
        <button type="button" onClick={onDismiss}>{t('Done')}</button>
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  )
}

function AccountRow({ account, own, onSave, onPassword }: {
  account: Account; own: boolean
  onSave: (account: Account) => void; onPassword: (issued: IssuedPassword) => void
}) {
  const requiresTwoFactor = account.role !== 'viewer' || account.requireTwoFactor
  return (
    <li>
      <details>
        <summary>
          <span>{account.name}<small>{account.email}</small></span>
          <span className="admin-badges">
            <small>{roleNames[account.role]}</small>
            {!account.active && <small>{t('Deactivated')}</small>}
            <small className={account.twoFactor ? 'admin-on' : undefined}>
              {account.twoFactor ? t('2FA on') : requiresTwoFactor ? t('2FA pending') : t('2FA off')}
            </small>
          </span>
        </summary>
        <ActionForm label={t('Edit {name}', { name: account.name })} submit={t('Save account')} action={async (data, form) => {
          const role = data.get('role') as Role
          const active = data.has('active')
          const requireTwoFactor = data.has('requireTwoFactor')
          const changes = {
            ...(role !== account.role && { role }),
            ...(active !== account.active && { active }),
            ...(role === 'viewer' && requireTwoFactor !== account.requireTwoFactor && { requireTwoFactor }),
            ...(data.has('resetTwoFactor') && { resetTwoFactor: true as const }),
          }
          if (data.has('generatePassword')) {
            const { temporaryPassword, ...saved } = await resetAccountPassword(account.id, changes)
            onSave(saved)
            onPassword({ email: saved.email, password: temporaryPassword })
          } else {
            if (!Object.keys(changes).length) return t('Nothing to change.')
            onSave(await updateAccount(account.id, changes))
          }
          form.querySelectorAll<HTMLInputElement>('[name=resetTwoFactor], [name=generatePassword]').forEach((input) => { input.checked = false })
          return t('Account saved.')
        }}>
          <RoleFields initialRole={account.role} requireTwoFactor={account.requireTwoFactor} />
          <label className="check"><input type="checkbox" name="active" defaultChecked={account.active} />{t('Active account')}</label>
          {!own && account.twoFactor && (
            <label className="check"><input type="checkbox" name="resetTwoFactor" />{t('Reset their two-step verification')}</label>
          )}
          {!own && (
            <label className="check"><input type="checkbox" name="generatePassword" />{t('Generate a new temporary password')}</label>
          )}
        </ActionForm>
      </details>
    </li>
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

export function AdminPanel({ user, onClose, onOwnChange }: {
  user: SessionUser; onClose: () => void; onOwnChange: () => void
}) {
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState('')
  const [filterRole, setFilterRole] = useState<Role | ''>('')
  const [creating, setCreating] = useState(false)
  const [issued, setIssued] = useState<IssuedPassword | null>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const filterId = useId()

  useEffect(() => {
    const abort = new AbortController()
    void getAdminOverview(abort.signal).then((data) => {
      if (!abort.signal.aborted) setOverview(data)
    }).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [attempt])

  function changeAccounts(update: (accounts: Account[]) => Account[]) {
    setOverview((current) => current && { ...current, accounts: update(current.accounts) })
  }
  function save(account: Account) {
    changeAccounts((accounts) => accounts.map((entry) => entry.id === account.id ? account : entry))
    if (account.id === user.id) onOwnChange()
  }

  const requests = overview?.accounts.filter(({ requested }) => requested) ?? []
  const term = search.trim().toLowerCase()
  const matching = overview?.accounts.filter((account) => !account.requested &&
    (!filterRole || account.role === filterRole) &&
    (account.name.toLowerCase().includes(term) || account.email.toLowerCase().includes(term))) ?? []

  return (
    <Panel id="admin" title={t('Admin dashboard')} onClose={onClose}>
      {error && (
        <div className="admin-error">
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={() => { setError(''); setAttempt((current) => current + 1) }}>{t('Try again')}</button>
        </div>
      )}
      {!overview && !error && <p role="status">{t('Loading accounts…')}</p>}
      {overview && (
        <>
          <DashboardStats {...overview} />
          {issued && <PasswordNotice key={issued.password} issued={issued} onDismiss={() => {
            setIssued(null)
            createButton.current?.focus()
          }} />}
          {creating && (
            <section id="admin-create">
              <h3>{t('Create account')}</h3>
              <ActionForm label={t('Create account')} submit={t('Create account')} action={async (data) => {
                const name = String(data.get('name')).trim()
                const { temporaryPassword, ...account } = await createAccount({
                  ...(name && { name }), email: String(data.get('email')),
                  role: data.get('role') as Role, requireTwoFactor: data.has('requireTwoFactor'),
                })
                changeAccounts((accounts) => [...accounts, account])
                setCreating(false)
                setIssued({ email: account.email, password: temporaryPassword })
              }}>
                <EmailField autoComplete="off" autoFocus />
                <Field label={t('Name (optional)')} name="name" maxLength={120} autoComplete="off" required={false} />
                <RoleFields initialRole="viewer" requireTwoFactor />
              </ActionForm>
            </section>
          )}
          {requests.length > 0 && (
            <Requests accounts={requests} onApproved={save}
              onRejected={(id) => changeAccounts((accounts) => accounts.filter((entry) => entry.id !== id))} />
          )}
          <section>
            <div className="admin-section-header">
              <h3>{t('Users')}</h3>
              <button type="button" ref={createButton} className={creating ? undefined : 'primary'}
                aria-expanded={creating} aria-controls={creating ? 'admin-create' : undefined}
                onClick={() => setCreating((open) => !open)}>{creating ? t('Cancel') : t('Create account')}</button>
            </div>
            <div className="admin-filters">
              <Field label={t('Search by name or email')} type="search" required={false}
                value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
              <div className="field">
                <label htmlFor={filterId}>{t('Role')}</label>
                <select id={filterId} value={filterRole} onChange={(event) => setFilterRole(event.currentTarget.value as Role | '')}>
                  <option value="">{t('All roles')}</option>
                  {Object.entries(roleNames).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                </select>
              </div>
            </div>
            {matching.length === 0 && <p role="status">{t('No matching users.')}</p>}
            <ul className="entries admin-users">
              {matching.map((account) => <AccountRow key={account.id} account={account} own={account.id === user.id} onSave={save} onPassword={setIssued} />)}
            </ul>
          </section>
        </>
      )}
    </Panel>
  )
}
