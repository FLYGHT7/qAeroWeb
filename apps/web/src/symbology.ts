import type { LayerStyle } from '../../../shared/viewer.ts'

export type Properties = Readonly<Record<string, unknown>>

/** Colores que se proponen para los valores de un atributo. */
const palette = [
  '#f04452', '#00a2ff', '#ffb300', '#3ddc84', '#b36bff', '#ff7ac6', '#00d1c7', '#ff7a1a', '#c6e03a', '#5b7cff',
  '#a0674b', '#e8d5a3', '#8fd3ff', '#9b1c31', '#1f8a4c', '#6b3fa0', '#ffd9e8', '#7a8b99', '#005f99', '#f2f2f2',
]

/** Reúne el número 5 y el texto "5". Lo que no es un valor simple queda vacío. */
export const valueText = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''

/** Devuelve la función que da color a cada elemento de una capa. */
export function colorizer({ color, by }: LayerStyle): (properties: Properties) => string {
  if (!by) return () => color
  const colors = new Map(by.colors.map((entry) => [entry.value, entry.color]))
  return (properties) => colors.get(valueText(Object.hasOwn(properties, by.field) ? properties[by.field] : undefined)) ?? color
}

/** Si un símbolo oscuro se lee mejor que uno blanco sobre este color. */
export function isLight(color: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.3
}

/** Si algún elemento usa el color del resto por no tener un valor de la lista. */
export function hasOthers({ by }: LayerStyle, features: readonly Properties[]): boolean {
  if (!by) return false
  const values = new Set(by.colors.map(({ value }) => value))
  return features.some((properties) => !values.has(valueText(properties[by.field])))
}

/** Conserva los colores ya elegidos y propone los demás sin repetir. */
export function proposeColors(values: readonly string[], chosen: Readonly<Record<string, string>> = {}): Record<string, string> {
  const used = new Set(values.flatMap((value) => Object.hasOwn(chosen, value) ? [chosen[value]] : []))
  const free = palette.filter((color) => !used.has(color))
  return Object.fromEntries(values.map((value) =>
    [value, Object.hasOwn(chosen, value) ? chosen[value] : free.shift() ?? palette[0]]))
}

const titleFields = [/^(name|nombre|title|t[ií]tulo)$/i, /nombre|name|nam$/i, /proyecto/i]

/** El nombre del elemento, si alguno de sus atributos parece serlo. */
export function titleOf(properties: Properties): string {
  const names = Object.keys(properties)
  for (const pattern of titleFields) {
    const text = valueText(properties[names.find((name) => pattern.test(name) && valueText(properties[name]).trim()) ?? '']).trim()
    if (text) return text
  }
  return ''
}
