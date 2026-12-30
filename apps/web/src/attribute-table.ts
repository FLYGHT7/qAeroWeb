import { matches } from './search.ts'
import { valueText } from './symbology.ts'
import type { Properties } from './symbology.ts'

export interface Row {
  /** Its position in the data of the layer. */
  index: number
  properties: Properties
}

export interface Sort {
  /** `null` is the number of the feature. */
  field: string | null
  descending: boolean
}

/** Every attribute of the layer that is shown. A feature may lack some. */
export function columnsOf(features: readonly Properties[], hiddenFields: readonly string[]): string[] {
  const names = new Set(features.flatMap((properties) => Object.keys(properties)))
  for (const name of hiddenFields) names.delete(name)
  return [...names]
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Numbers go before texts, and the rows without a value go last in both directions. */
function compare(a: string, b: string, descending: boolean): number {
  if (!a || !b) return Number(!a) - Number(!b)
  const [first, second] = [Number(a), Number(b)]
  const order = Number.isNaN(first) || Number.isNaN(second)
    ? Number(Number.isNaN(first)) - Number(Number.isNaN(second)) || collator.compare(a, b) : first - second
  return descending ? -order : order
}

/** The rows of the features that are drawn and have the text in some column. */
export function rowsOf(
  features: readonly Properties[], columns: readonly string[], drawn: (properties: Properties) => boolean, query: string, { field, descending }: Sort,
): Row[] {
  const rows = features.map((properties, index): Row => ({ index, properties }))
    .filter(({ properties }) => drawn(properties) && matches(query, columns.map((name) => properties[name])))
  if (field === null) return descending ? rows.reverse() : rows
  const keys = new Map(rows.map((row) => [row, valueText(row.properties[field]).trim()]))
  return rows.sort((a, b) => compare(keys.get(a)!, keys.get(b)!, descending))
}
