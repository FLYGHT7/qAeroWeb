import { useSyncExternalStore } from 'react'
import { getLanguage, setLanguage, subscribe } from './language.ts'

/** Switches between English and Spanish. It is written in the other language, for people who do not understand the current one. */
export function LanguageButton() {
  const spanish = useSyncExternalStore(subscribe, getLanguage) === 'es'
  const label = spanish ? 'View in English' : 'Ver en español'
  return (
    <button type="button" className="language" lang={spanish ? 'en' : 'es'} aria-label={label} title={label}
      onClick={() => setLanguage(spanish ? 'en' : 'es')}>{spanish ? 'EN' : 'ES'}</button>
  )
}
