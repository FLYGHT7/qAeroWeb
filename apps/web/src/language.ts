import { fill } from '../../../shared/language.ts'
import type { Language, Params } from '../../../shared/language.ts'
import { spanish } from './spanish.ts'

export type TextKey = keyof typeof spanish

const storageKey = 'language'
const listeners = new Set<() => void>()
let language: Language = 'en'

export const getLanguage = () => language

/** Translates to the chosen language. Call it when rendering, not when the module loads, so that a change shows. */
export const t = (key: TextKey, params?: Params) => fill(language === 'es' ? spanish[key] : key, params)

export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(language, options).format(value)

export const formatDate = (value: string) =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

export const featureCount = (count: number) =>
  count === 1 ? t('1 feature') : t('{count} features', { count: formatNumber(count) })

export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setLanguage(next: Language) {
  language = next
  for (const listener of listeners) listener()
}

function describePage() {
  document.documentElement.lang = language
  document.title = `FLYGHT7 · ${t('Web viewer')}`
}

/** The viewer opens in English unless Spanish was chosen in this browser. */
export function startLanguage() {
  // The browser may block storage. Then the choice lasts until the page reloads.
  try {
    if (localStorage.getItem(storageKey) === 'es') language = 'es'
  } catch { /* No storage. */ }
  describePage()
  subscribe(() => {
    describePage()
    try {
      localStorage.setItem(storageKey, language)
    } catch { /* No storage. */ }
  })
}
