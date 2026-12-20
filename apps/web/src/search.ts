import type { LayerSummary } from '../../../shared/viewer.ts'
import type { Feature } from './map-types.ts'
import { titleOf, valueText } from './symbology.ts'
import type { Properties } from './symbology.ts'
import { t } from './language.ts'

export interface Found {
  feature: Feature
  title: string
  /** Dónde estaba el texto, si no era en el nombre. */
  where?: { field: string; value: string }
}

export const maximumResults = 50
/** Los textos más largos son descripciones: daría resultados sin relación. */
const maximumLength = 200

const simple = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Busca en los atributos sin distinguir tildes ni mayúsculas. Primero, lo que coincide en el nombre. */
export function search(
  query: string, layers: readonly LayerSummary[], propertiesOf: (layerId: string) => readonly Properties[],
): { results: Found[]; total: number } {
  const wanted = simple(query)
  if (!wanted) return { results: [], total: 0 }
  const ranks: Found[][] = [[], [], []]
  for (const { id: layerId } of layers) {
    for (const [index, properties] of propertiesOf(layerId).entries()) {
      const name = titleOf(properties)
      const title = name || t('Feature {number}', { number: index + 1 })
      const feature = { layerId, index, properties }
      const place = simple(name).indexOf(wanted)
      if (place >= 0) {
        ranks[place === 0 ? 0 : 1].push({ feature, title })
        continue
      }
      const entry = Object.entries(properties).find(([, value]) => {
        const text = valueText(value)
        return text.length <= maximumLength && simple(text).includes(wanted)
      })
      if (entry) ranks[2].push({ feature, title, where: { field: entry[0], value: valueText(entry[1]) } })
    }
  }
  const all = ranks.flat()
  return { results: all.slice(0, maximumResults), total: all.length }
}
