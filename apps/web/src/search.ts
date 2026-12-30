import type { LayerSummary } from '../../../shared/viewer.ts'
import type { Feature } from './map-types.ts'
import { drawnWith, titleOf, valueText } from './symbology.ts'
import type { HiddenValues, Properties } from './symbology.ts'
import { t } from './language.ts'

export interface Found {
  feature: Feature
  title: string
  /** Where the text was found, if not in the name. */
  where?: { field: string; value: string }
}

export const maximumResults = 50
/** Longer texts are descriptions: they would give unrelated results. */
const maximumLength = 200

const simple = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Whether one of the values has the text, ignoring accents and case. Without text, they all match. */
export function matches(query: string, values: readonly unknown[]): boolean {
  const wanted = simple(query)
  return !wanted || values.some((value) => {
    const text = valueText(value)
    return text.length <= maximumLength && simple(text).includes(wanted)
  })
}

/** Searches the attributes shown of what is drawn, ignoring accents and case. Name matches come first. */
export function search(
  query: string, layers: readonly LayerSummary[], propertiesOf: (layerId: string) => readonly Properties[],
  hidden: Readonly<Record<string, HiddenValues>>,
): { results: Found[]; total: number } {
  const wanted = simple(query)
  if (!wanted) return { results: [], total: 0 }
  const ranks: Found[][] = [[], [], []]
  for (const { id: layerId, style, hiddenFields } of layers) {
    const drawn = drawnWith(style, hidden[layerId])
    for (const [index, properties] of propertiesOf(layerId).entries()) {
      if (!drawn(properties)) continue
      const name = titleOf(properties)
      const title = name || t('Feature {number}', { number: index + 1 })
      const feature = { layerId, index, properties }
      const place = simple(name).indexOf(wanted)
      if (place >= 0) {
        ranks[place === 0 ? 0 : 1].push({ feature, title })
        continue
      }
      const entry = Object.entries(properties).find(([field, value]) => !hiddenFields.includes(field) && matches(wanted, [value]))
      if (entry) ranks[2].push({ feature, title, where: { field: entry[0], value: valueText(entry[1]) } })
    }
  }
  const all = ranks.flat()
  return { results: all.slice(0, maximumResults), total: all.length }
}
