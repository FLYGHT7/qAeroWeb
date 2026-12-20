import { useSyncExternalStore } from 'react'
import { getLanguage, setLanguage, subscribe } from './language.ts'

/** Cambia entre inglés y español. Va escrito en el otro idioma, para quien no entiende el actual. */
export function LanguageButton() {
  const spanish = useSyncExternalStore(subscribe, getLanguage) === 'es'
  const label = spanish ? 'View in English' : 'Ver en español'
  return (
    <button type="button" className="language" lang={spanish ? 'en' : 'es'} aria-label={label} title={label}
      onClick={() => setLanguage(spanish ? 'en' : 'es')}>{spanish ? 'EN' : 'ES'}</button>
  )
}
