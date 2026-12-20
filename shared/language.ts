export type Language = 'en' | 'es'
export type Params = Readonly<Record<string, string | number>>

/** Pone los valores en su lugar: «{count} layers» con { count: 3 } da «3 layers». */
export const fill = (text: string, params: Params = {}) =>
  text.replace(/\{(\w+)\}/g, (place, name: string) => Object.hasOwn(params, name) ? String(params[name]) : place)
