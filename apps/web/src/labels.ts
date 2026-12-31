import { Cartesian2, Cartesian3, Color, ConstantProperty, HeightReference, LabelStyle, VerticalOrigin } from 'cesium'
import type { GeoJsonDataSource } from 'cesium'
import { maximumLabels } from '../../../shared/viewer.ts'
import type { Halo, LabelFont, LayerLabel } from '../../../shared/viewer.ts'
import { labelPlace } from './label-place.ts'
import type { Geometry } from './label-place.ts'
import { valueText } from './symbology.ts'
import type { Properties } from './symbology.ts'

/** The fonts of each device: the viewer does not download any. */
const families: Record<LabelFont, string> = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' }
/** In parts of 48 of the text size. Cesium cannot draw more than 6. */
const haloWidths: Record<Halo, number> = { none: 0, thin: 2.5, wide: 5 }

/** Writes an attribute next to each feature. `markerBelow` is how far the marker of a feature reaches below its point, in pixels. */
export function addLabels(
  { entities }: GeoJsonDataSource, geometries: readonly (Geometry | null)[], properties: readonly Properties[],
  { field, font, size, color, halo, haloColor }: LayerLabel, markerBelow: (properties: Properties) => number,
) {
  const shared = {
    font: new ConstantProperty(`600 ${size}px ${families[font]}`),
    style: new ConstantProperty(halo === 'none' ? LabelStyle.FILL : LabelStyle.FILL_AND_OUTLINE),
    fillColor: new ConstantProperty(Color.fromCssColorString(color)),
    outlineColor: new ConstantProperty(Color.fromCssColorString(haloColor)),
    outlineWidth: new ConstantProperty(haloWidths[halo]),
    heightReference: new ConstantProperty(HeightReference.CLAMP_TO_GROUND),
  }
  const below = (reach: number) => ({ verticalOrigin: new ConstantProperty(VerticalOrigin.TOP), pixelOffset: new ConstantProperty(new Cartesian2(0, reach + 2)) })
  const over = { verticalOrigin: new ConstantProperty(VerticalOrigin.CENTER) }
  let count = 0
  for (const [index, geometry] of geometries.entries()) {
    const text = Object.hasOwn(properties[index], field) ? valueText(properties[index][field]).trim() : ''
    const place = text ? labelPlace(geometry) : null
    if (!place) continue
    if (++count > maximumLabels) break
    entities.add({
      // It starts with the index of the feature, like the other entities: clicking the label chooses it.
      id: `${index}label`,
      position: Cartesian3.fromDegrees(...place.position),
      label: { ...shared, ...(place.onMarker ? below(markerBelow(properties[index])) : over), text },
    })
  }
}
