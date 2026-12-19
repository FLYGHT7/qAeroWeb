import {
  Cartesian2, Cartesian3, Cartographic, Color, CustomDataSource, EllipsoidGeodesic, HeightReference, LabelStyle,
  VerticalOrigin,
} from 'cesium'
import type { Position } from './map-types.ts'
import { distanceText } from './distance.ts'

const color = Color.fromCssColorString('#fde047')

/** Metros por el suelo entre dos puntos, sobre el elipsoide WGS 84. */
function metersBetween([west, south]: Position, [east, north]: Position): number {
  return new EllipsoidGeodesic(Cartographic.fromDegrees(west, south), Cartographic.fromDegrees(east, north)).surfaceDistance
}

/** Distancia desde el primer punto hasta cada uno. */
export function distances(points: readonly Position[]): number[] {
  let total = 0
  return points.map((point, index) => total += index ? metersBetween(points[index - 1], point) : 0)
}

export function drawRuler({ entities }: CustomDataSource, points: readonly Position[]) {
  entities.suspendEvents()
  entities.removeAll()
  const positions = points.map(([longitude, latitude]) => Cartesian3.fromDegrees(longitude, latitude))
  const totals = distances(points)
  if (points.length > 1) entities.add({ polyline: { positions, clampToGround: true, width: 4, material: color } })
  for (const [index, position] of positions.entries()) {
    entities.add({
      position,
      point: { pixelSize: 9, color, outlineColor: Color.BLACK, outlineWidth: 2, heightReference: HeightReference.CLAMP_TO_GROUND },
      label: index === 0 ? undefined : {
        text: distanceText(totals[index]), font: '700 13px sans-serif', style: LabelStyle.FILL, fillColor: Color.BLACK,
        showBackground: true, backgroundColor: color, backgroundPadding: new Cartesian2(6, 4),
        verticalOrigin: VerticalOrigin.TOP, pixelOffset: new Cartesian2(0, 12), heightReference: HeightReference.CLAMP_TO_GROUND,
      },
    })
  }
  entities.resumeEvents()
}
