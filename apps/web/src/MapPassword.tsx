import { unlockProject } from './api.ts'
import { ActionForm, Field } from './forms.tsx'
import { t } from './language.ts'

/** Asks for the password of a project that this account, or nobody signed in, was given. */
export function MapPassword({ slug, onUnlocked, onSignIn }: { slug: string; onUnlocked: () => void; onSignIn?: () => void }) {
  return (
    <section className="glass card status-center" aria-labelledby="map-password-title">
      <h2 id="map-password-title">{t('This map has a password')}</h2>
      <ActionForm label={t('This map has a password')} submit={t('Open map')} action={async (data) => {
        await unlockProject(slug, String(data.get('map-password')))
        onUnlocked()
      }}>
        <Field label={t('Password')} name="map-password" type="password" maxLength={128} autoComplete="off" autoFocus enterKeyHint="go"
          hint={t('Ask whoever shared the link with you.')} />
      </ActionForm>
      {onSignIn && <button type="button" onClick={onSignIn}>{t('Sign in')}</button>}
    </section>
  )
}
