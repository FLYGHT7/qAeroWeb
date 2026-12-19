import { useEffect, useMemo, useState } from 'react'
import { encode } from 'uqr'
import type { SessionUser, TwoFactorSetup, TwoFactorStatus } from '../../../shared/viewer.ts'
import { disableTwoFactor, enableTwoFactor, getTwoFactor, sendCode, startTwoFactor } from './api.ts'
import { ActionForm, Field, messageOf } from './forms.tsx'

const CodeField = () => (
  <Field label="Código de 6 dígitos" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{3}\s?\d{3}\s*"
    title="Los 6 números que muestra la app" maxLength={9} autoFocus enterKeyHint="go" />
)

/** Segundo paso al entrar. */
export function CodeForm({ onVerified }: { onVerified: (user: SessionUser) => void }) {
  const [recovery, setRecovery] = useState(false)
  return (
    <>
      <p>{recovery ? 'Escribe uno de tus códigos de recuperación. Cada uno sirve una sola vez.' : 'Escribe el código que muestra tu app de verificación.'}</p>
      <ActionForm key={String(recovery)} label="Verificación en dos pasos" submit="Verificar" action={async (data) => {
        onVerified((await sendCode(String(data.get('code')))).user)
      }}>
        {recovery
          ? <Field label="Código de recuperación" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} autoFocus enterKeyHint="go" />
          : <CodeField />}
      </ActionForm>
      <button type="button" onClick={() => setRecovery(!recovery)}>{recovery ? 'Usar la app de verificación' : 'No tengo el teléfono'}</button>
    </>
  )
}

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    // Los lectores necesitan un margen blanco de cuatro módulos.
    const { data, size } = encode(text, { ecc: 'M', border: 4 })
    return { size, path: data.flatMap((row, y) => row.flatMap((dark, x) => dark ? `M${x} ${y}h1v1h-1z` : [])).join('') }
  }, [text])
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Código QR para la app de verificación" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" />
    </svg>
  )
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState('')
  return (
    <div className="two-factor" role="group" aria-label="Códigos de recuperación">
      <p role="status"><strong>Verificación activada.</strong> Guarda estos códigos fuera del teléfono. Cada uno permite entrar una vez si lo pierdes, y no se volverán a mostrar.</p>
      <ul className="codes">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
      <div className="row">
        <button type="button" onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(
          () => setCopied('Copiados.'), () => setCopied('No se pudieron copiar. Selecciónalos a mano.'))}>Copiar</button>
        <button type="button" className="primary" onClick={onDone}>Ya los guardé</button>
      </div>
      <p className="result" role="status">{copied}</p>
    </div>
  )
}

/** Vincula una app de códigos. Al terminar enseña los códigos de recuperación. */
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
    return <><p className="error" role="alert">{error}</p><button type="button" onClick={() => setAttempt(attempt + 1)}>Reintentar</button></>
  }
  if (!setup) return <p role="status">Preparando…</p>
  return (
    <div className="two-factor">
      <ol>
        <li>Instala una app de verificación, como Google Authenticator, Microsoft Authenticator o Aegis.</li>
        <li>Escanea este código con ella.</li>
        <li>Escribe los 6 dígitos que te muestre.</li>
      </ol>
      <QrCode text={setup.uri} />
      <details>
        <summary>No puedo escanearlo</summary>
        <p>Si estás en el teléfono, <a href={setup.uri}>ábrelo en la app</a>. O escribe esta clave en ella:</p>
        <code className="secret">{setup.secret.match(/.{4}/g)!.join(' ')}</code>
      </details>
      <ActionForm label="Activar verificación en dos pasos" submit="Activar" action={async (data) => {
        setCodes((await enableTwoFactor(String(data.get('code')))).recoveryCodes)
      }}>
        <CodeField />
      </ActionForm>
    </div>
  )
}

/** Sección del panel Cuenta. */
export function TwoFactorSection({ user }: { user: SessionUser }) {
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
      <h3>Verificación en dos pasos</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {password !== undefined ? (
        <TwoFactorForm password={password} onDone={refresh} />
      ) : status && (
        <>
          <p>
            {status.enabled
              ? `Activada. Te ${status.recoveryCodes === 1 ? 'queda 1 código' : `quedan ${status.recoveryCodes} códigos`} de recuperación.`
              : 'Desactivada. Al activarla, para entrar también hará falta un código de tu teléfono.'}
          </p>
          <ActionForm key={version} label="Verificación en dos pasos" submit={status.enabled ? 'Cambiar de teléfono o de códigos' : 'Activar'}
            action={async (data, form) => {
              const typed = String(data.get('two-factor-password'))
              if (data.has('disable')) {
                await disableTwoFactor(typed)
                form.reset()
                refresh()
              } else setPassword(typed)
            }}>
            <Field label="Tu contraseña" name="two-factor-password" type="password" autoComplete="current-password" />
            {status.enabled && user.role === 'viewer' && <label className="check"><input type="checkbox" name="disable" />Desactivarla</label>}
          </ActionForm>
        </>
      )}
    </section>
  )
}
