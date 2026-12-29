import type { LayerStyle } from '../../../shared/viewer.ts'

export type Properties = Readonly<Record<string, unknown>>

/** Colors proposed for the values of an attribute. */
const palette = [
  '#f04452', '#00a2ff', '#ffb300', '#3ddc84', '#b36bff', '#ff7ac6', '#00d1c7', '#ff7a1a', '#c6e03a', '#5b7cff',
  '#a0674b', '#e8d5a3', '#8fd3ff', '#9b1c31', '#1f8a4c', '#6b3fa0', '#ffd9e8', '#7a8b99', '#005f99', '#f2f2f2',
]

/** Treats the number 5 and the text "5" as the same. Anything that is not a simple value becomes empty. */
export const valueText = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''

const valueIn = (properties: Properties, field: string) => valueText(Object.hasOwn(properties, field) ? properties[field] : undefined)

/** The values of an attribute that are turned off in the legend. `null` stands for the ones that are not in the list. */
export interface HiddenValues { field: string; values: ReadonlySet<string | null> }

/** Returns the function that says whether each feature of a layer is drawn. What was turned off for another attribute does not count. */
export function drawnWith({ by }: LayerStyle, hidden: HiddenValues | undefined): (properties: Properties) => boolean {
  if (!by || hidden?.field !== by.field) return () => true
  const listed = new Set(by.colors.map(({ value }) => value))
  return (properties) => {
    const value = valueIn(properties, by.field)
    return !hidden.values.has(listed.has(value) ? value : null)
  }
}

/** Returns the function that colors each feature of a layer. */
export function colorizer({ color, by }: LayerStyle): (properties: Properties) => string {
  if (!by) return () => color
  const colors = new Map(by.colors.map((entry) => [entry.value, entry.color]))
  return (properties) => colors.get(valueIn(properties, by.field)) ?? color
}

/** Changes when the layer has to be drawn again. The opacity changes on what is already drawn. */
export const drawingOf = (style: LayerStyle): string => JSON.stringify({ ...style, fillOpacity: undefined })

/** Whether a dark symbol reads better than a white one on this color. */
export function isLight(color: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.3
}

/** Whether some feature uses the color for the rest because its value is not in the list. */
export function hasOthers({ by }: LayerStyle, features: readonly Properties[]): boolean {
  if (!by) return false
  const values = new Set(by.colors.map(({ value }) => value))
  return features.some((properties) => !values.has(valueText(properties[by.field])))
}

/** Keeps the colors already chosen and proposes the others without repeating. */
export function proposeColors(values: readonly string[], chosen: Readonly<Record<string, string>> = {}): Record<string, string> {
  const used = new Set(values.flatMap((value) => Object.hasOwn(chosen, value) ? [chosen[value]] : []))
  const free = palette.filter((color) => !used.has(color))
  return Object.fromEntries(values.map((value) =>
    [value, Object.hasOwn(chosen, value) ? chosen[value] : free.shift() ?? palette[0]]))
}

const titleFields = [/^(name|nombre|title|t[ií]tulo)$/i, /nombre|name|nam$/i, /proyecto/i]

/** The feature's name, if one of its attributes looks like one. */
export function titleOf(properties: Properties): string {
  const names = Object.keys(properties)
  for (const pattern of titleFields) {
    const text = valueText(properties[names.find((name) => pattern.test(name) && valueText(properties[name]).trim()) ?? '']).trim()
    if (text) return text
  }
  return ''
}
