import type { Bounds } from '../../../shared/viewer.ts'

export type MapMode = '2D' | '3D'
export type Basemap = 'satellite' | 'streets'

export type LayerReport =
  | { state: 'loading' }
  | { state: 'ready'; bytes: number; downloadMs: number; renderMs: number }
  | { state: 'error'; message: string }

/** Lo que los paneles pueden pedirle al mapa abierto. */
export interface MapHandle {
  readView: () => Bounds | null
  goTo: (bounds: Bounds) => void
}
