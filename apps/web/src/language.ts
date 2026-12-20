import { fill } from '../../../shared/language.ts'
import type { Language, Params } from '../../../shared/language.ts'
import { spanish } from './spanish.ts'

export type TextKey = keyof typeof spanish

const storageKey = 'language'
const listeners = new Set<() => void>()
let language: Language = 'en'

export const getLanguage = () => language

/** Traduce al idioma elegido. Se llama al dibujar, no al cargar el módulo, para que el cambio se note. */
export const t = (key: TextKey, params?: Params) => fill(language === 'es' ? spanish[key] : key, params)

export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(language, options).format(value)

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

/** El visor abre en inglés salvo que en este navegador se haya elegido español. */
export function startLanguage() {
  // El navegador puede tener bloqueado el almacenamiento. Entonces la elección dura hasta recargar.
  try {
    if (localStorage.getItem(storageKey) === 'es') language = 'es'
  } catch { /* Sin almacenamiento. */ }
  describePage()
  subscribe(() => {
    describePage()
    try {
      localStorage.setItem(storageKey, language)
    } catch { /* Sin almacenamiento. */ }
  })
}
