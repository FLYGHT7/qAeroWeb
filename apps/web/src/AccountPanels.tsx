import { useState } from 'react'
import type { SessionUser } from '../../../shared/viewer.ts'
import { changeName, changePassword, login, logout, register } from './api.ts'
import { ActionForm, EmailField, Field, messageOf, NewPasswordFields, Panel, roleNames } from './forms.tsx'
import { CodeForm, TwoFactorForm, TwoFactorSection } from './TwoFactor.tsx'
import { t } from './language.ts'
import { LanguageButton } from './LanguageButton.tsx'

function Register({ onBack }: { onBack: () => void }) {
  const [submitted, setSubmitted] = useState(false)
  return (
    <main className="login">
      <div className="glass card">
        <header><h1>{submitted ? t('Continue to sign in') : t('Create account')}</h1><LanguageButton /></header>
        {submitted ? (
          <p role="status">{t('Sign in with your email and password. For a new account, set up two-step verification to get started.')}</p>
        ) : (
          <>
            <p>{t('You will be able to create your own maps and view the ones shared with you.')}</p>
            <ActionForm label={t('Create account')} submit={t('Create account')} action={async (data) => {
              await register({ name: String(data.get('name')), email: String(data.get('email')), password: String(data.get('password')) })
              setSubmitted(true)
            }}>
              <Field label={t('Name')} name="name" maxLength={120} autoComplete="name" autoFocus />
              <EmailField autoComplete="username" />
              <NewPasswordFields label={t('Password')} />
            </ActionForm>
          </>
        )}
        <button type="button" onClick={onBack}>{submitted ? t('Sign in') : t('Back to sign in')}</button>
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

/** What comes after the password: the code, a password of one's own, or setting up verification. */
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
              <NewPasswordFields label={t('New password')} />
            </ActionForm>
          </>
        )}
        {step === 'setup' && (
          <>
            <p>{t('Set up an authenticator app to finish signing in.')}</p>
            <TwoFactorForm onDone={onDone} />
          </>
        )}
        <button type="button" onClick={() => void logout().then(onLogout, (reason) => setError(messageOf(reason)))}>{t('Sign out')}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  )
}

export function AccountPanel({ user, onClose, onLogout, onOpenAdmin, onOwnChange }: {
  user: SessionUser; onClose: () => void; onLogout: () => void; onOpenAdmin: () => void; onOwnChange: () => void
}) {
  const [error, setError] = useState('')
  return (
    <Panel id="account" title={t('Account')} onClose={onClose}>
      <p><strong>{user.name}</strong><br />{roleNames[user.role]}</p>
      <div className="row">
        {user.role === 'admin' && <button type="button" onClick={onOpenAdmin}>{t('Admin dashboard')}</button>}
        <button type="button" onClick={() => void logout().then(onLogout, (reason) => setError(messageOf(reason)))}>{t('Sign out')}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <section>
        <h3>{t('Display name')}</h3>
        <ActionForm label={t('Display name')} submit={t('Save name')} action={async (data) => {
          await changeName(String(data.get('name')))
          onOwnChange()
          return t('Name saved.')
        }}>
          <Field label={t('Name')} name="name" maxLength={120} autoComplete="name" defaultValue={user.name} />
        </ActionForm>
      </section>
      <TwoFactorSection />
      <section>
        <h3>{t('Change password')}</h3>
        <ActionForm label={t('Change password')} submit={t('Change password')} resetOnSuccess action={async (data) => {
          await changePassword(String(data.get('current')), String(data.get('password')))
          return t('Password changed. Your other sessions were signed out.')
        }}>
          <Field label={t('Current password')} name="current" type="password" autoComplete="current-password" />
          <NewPasswordFields label={t('New password')} />
        </ActionForm>
      </section>
    </Panel>
  )
}
