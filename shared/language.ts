export type Language = 'en' | 'es'
export type Params = Readonly<Record<string, string | number>>

/** Puts the values in place: "{count} layers" with { count: 3 } gives "3 layers". */
export const fill = (text: string, params: Params = {}) =>
  text.replace(/\{(\w+)\}/g, (place, name: string) => Object.hasOwn(params, name) ? String(params[name]) : place)
