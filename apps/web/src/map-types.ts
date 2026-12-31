import type { BasemapName, Bounds } from '../../../shared/viewer.ts'
import type { Properties } from './symbology.ts'
import type { Position } from '../../../shared/viewer.ts'

export type MapMode = '2D' | '3D'
export interface Basemap {
  name: BasemapName
  /** From 0 to 1. What shows through is white. */
  opacity: number
  /** Fills the map when there is no basemap. */
  color: string
}

export type LayerReport =
  | { state: 'loading' }
  | { state: 'ready'; bytes: number; downloadMs: number; renderMs: number; hasOthers: boolean }
  | { state: 'error'; message: string }

/** The most features offered when a point is clicked. */
export const maximumPicks = 20

/** A map feature: its layer, its position in the data and its attributes. */
export interface Feature {
  layerId: string
  index: number
  properties: Properties
}

export type { Position }

/** What the panels can ask of the open map. */
export interface MapHandle {
  readView: () => Bounds | null
  /** Frames a layer with a margin around it. */
  goTo: (bounds: Bounds) => void
  /** Shows exactly this view. */
  show: (bounds: Bounds) => void
  zoom: (direction: 'in' | 'out') => void
  /** Removes the tilt and rotation in 3D, without changing place. */
  topView: () => void
  /** The place at the center of the map. */
  center: () => Position
  /** Attributes of the features of a layer that is already drawn. */
  propertiesOf: (layerId: string) => readonly Properties[]
  /** `covered` is the part of the map under the attribute table, from 0 to 1. */
  goToFeature: (feature: Feature, covered: number) => void
  /** Says where a place is in the map area each time the map moves, or the middle of the feature without one. Returns how to stop. */
  follow: (feature: Feature, place: Position | undefined, onMove: (point: { x: number; y: number }) => void) => () => void
}
