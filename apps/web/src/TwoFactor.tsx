import { useEffect, useMemo, useState } from 'react'
import { encode } from 'uqr'
import type { SessionUser, TwoFactorSetup, TwoFactorStatus } from '../../../shared/viewer.ts'
import { disableTwoFactor, enableTwoFactor, getTwoFactor, sendCode, startTwoFactor } from './api.ts'
import { ActionForm, Field, messageOf } from './forms.tsx'
import { t } from './language.ts'

const CodeField = () => (
  <Field label={t('6-digit code')} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{3}\s?\d{3}\s*"
    title={t('The 6 digits shown in the app')} maxLength={9} autoFocus enterKeyHint="go" />
)

/** Second step when signing in. */
export function CodeForm({ onVerified }: { onVerified: (user: SessionUser) => void }) {
  const [recovery, setRecovery] = useState(false)
  return (
    <>
      <p>{recovery ? t('Enter one of your recovery codes. Each one works only once.') : t('Enter the code shown in your authenticator app.')}</p>
      <ActionForm key={String(recovery)} label={t('Two-step verification')} submit={t('Verify')} action={async (data) => {
        onVerified((await sendCode(String(data.get('code')))).user)
      }}>
        {recovery
          ? <Field label={t('Recovery code')} name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} autoFocus enterKeyHint="go" />
          : <CodeField />}
      </ActionForm>
      <button type="button" onClick={() => setRecovery(!recovery)}>{recovery ? t('Use the authenticator app') : t('I do not have my phone')}</button>
    </>
  )
}

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    // Scanners need a white margin of four modules.
    const { data, size } = encode(text, { ecc: 'M', border: 4 })
    return { size, path: data.flatMap((row, y) => row.flatMap((dark, x) => dark ? `M${x} ${y}h1v1h-1z` : [])).join('') }
  }, [text])
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={t('QR code for the authenticator app')} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" />
    </svg>
  )
}

/** With a byte order mark, so that Excel reads the accents of the heading. */
function downloadCodes(codes: string[]) {
  const url = URL.createObjectURL(new Blob([`\ufeff${[t('Recovery code'), ...codes].join('\r\n')}\r\n`], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'flyght7-recovery-codes.csv'
  link.click()
  URL.revokeObjectURL(url)
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState('')
  return (
    <div className="two-factor" role="group" aria-label={t('Recovery codes')}>
      <p role="status"><strong>{t('Verification is on.')}</strong> {t('Keep these codes somewhere other than your phone. Each one lets you sign in once if you lose it, and they will not be shown again.')}</p>
      <ul className="codes">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
      <div className="row">
        <button type="button" onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(
          () => setCopied(t('Copied.')), () => setCopied(t('They could not be copied. Select them by hand.')))}>{t('Copy')}</button>
        <button type="button" onClick={() => downloadCodes(codes)}>{t('Download CSV')}</button>
        <button type="button" className="primary" onClick={onDone}>{t('I have saved them')}</button>
      </div>
      <p className="result" role="status">{copied}</p>
    </div>
  )
}

/** Links an authenticator app. When done, shows the recovery codes. */
export function TwoFactorForm({ password, onDone }: { password?: string; onDone: () => void }) {
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setError('')
    startTwoFactor(password).then((next) => { if (active) setSetup(next) }, (reason) => { if (active) setError(messageOf(reason)) })
    return () => { active = false }
  }, [password, attempt])

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />
  if (error) {
    return <><p className="error" role="alert">{error}</p><button type="button" onClick={() => setAttempt(attempt + 1)}>{t('Try again')}</button></>
  }
  if (!setup) return <p role="status">{t('Getting ready…')}</p>
  return (
    <div className="two-factor">
      <ol>
        <li>{t('Install an authenticator app, such as Google Authenticator, Microsoft Authenticator or Aegis.')}</li>
        <li>{t('Scan this code with it.')}</li>
        <li>{t('Enter the 6 digits it shows.')}</li>
      </ol>
      <QrCode text={setup.uri} />
      <details>
        <summary>{t('I cannot scan it')}</summary>
        <p>{t('If you are on your phone:')} <a href={setup.uri}>{t('open it in the app')}</a>. {t('Or type this key into the app:')}</p>
        <code className="secret">{setup.secret.match(/.{4}/g)!.join(' ')}</code>
      </details>
      <ActionForm label={t('Turn on two-step verification')} submit={t('Turn on')} action={async (data) => {
        setCodes((await enableTwoFactor(String(data.get('code')))).recoveryCodes)
      }}>
        <CodeField />
      </ActionForm>
    </div>
  )
}

/** Section of the Account panel. */
export function TwoFactorSection() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null)
  const [password, setPassword] = useState<string>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    getTwoFactor(abort.signal).then(setStatus, (reason) => { if (!abort.signal.aborted) setError(messageOf(reason)) })
    return () => abort.abort()
  }, [version])

  const refresh = () => { setPassword(undefined); setVersion(version + 1) }
  return (
    <section>
      <h3>{t('Two-step verification')}</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {password !== undefined ? (
        <TwoFactorForm password={password} onDone={refresh} />
      ) : status && (
        <>
          <p>
            {status.enabled
              ? status.recoveryCodes === 1 ? t('On. You have 1 recovery code left.') : t('On. You have {count} recovery codes left.', { count: status.recoveryCodes })
              : t('Off. Once it is on, signing in will also need a code from your phone.')}
          </p>
          <ActionForm key={version} label={t('Two-step verification')} submit={status.enabled ? t('Change phone or codes') : t('Turn on')}
            action={async (data, form) => {
              const typed = String(data.get('two-factor-password'))
              if (data.has('disable')) {
                await disableTwoFactor(typed)
                form.reset()
                refresh()
              } else setPassword(typed)
            }}>
            <Field label={t('Your password')} name="two-factor-password" type="password" autoComplete="current-password" />
            {status.enabled && !status.required && <label className="check"><input type="checkbox" name="disable" />{t('Turn it off')}</label>}
          </ActionForm>
        </>
      )}
    </section>
  )
}
