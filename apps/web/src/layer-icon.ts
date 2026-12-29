import type { LayerStyle, MarkerIcon } from '../../../shared/viewer.ts'
import { valueText } from './symbology.ts'
import type { Properties } from './symbology.ts'

/** Returns the function that chooses the icon of each feature of a layer: the one of its value or, without one, the one of the layer. */
export function iconChooser({ icon, by }: LayerStyle): (properties: Properties) => MarkerIcon | undefined {
  if (!by) return () => icon
  const icons = new Map(by.colors.map((entry) => [entry.value, entry.icon]))
  return (properties) => icons.get(valueText(Object.hasOwn(properties, by.field) ? properties[by.field] : undefined)) ?? icon
}
