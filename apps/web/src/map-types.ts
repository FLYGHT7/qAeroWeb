import type { Bounds } from '../../../shared/viewer.ts'
import type { Properties } from './symbology.ts'

export type MapMode = '2D' | '3D'
export type Basemap = 'satellite' | 'streets'

export type LayerReport =
  | { state: 'loading' }
  | { state: 'ready'; bytes: number; downloadMs: number; renderMs: number; hasOthers: boolean }
  | { state: 'error'; message: string }

/** Elementos que se ofrecen como máximo al pulsar un punto. */
export const maximumPicks = 20

/** Elemento del mapa: su capa, su posición en los datos y sus atributos. */
export interface Feature {
  layerId: string
  index: number
  properties: Properties
}

export type Position = [longitude: number, latitude: number]

/** Lo que los paneles pueden pedirle al mapa abierto. */
export interface MapHandle {
  readView: () => Bounds | null
  /** Encuadra una capa con un margen a su alrededor. */
  goTo: (bounds: Bounds) => void
  /** Muestra exactamente este encuadre. */
  show: (bounds: Bounds) => void
  zoom: (direction: 'in' | 'out') => void
  /** Quita la inclinación y el giro en 3D, sin cambiar de lugar. */
  topView: () => void
  /** Atributos de los elementos de una capa ya dibujada. */
  propertiesOf: (layerId: string) => readonly Properties[]
  goToFeature: (feature: Feature) => void
}
