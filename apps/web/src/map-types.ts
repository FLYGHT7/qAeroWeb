export type MapMode = '2D' | '3D'
export type Basemap = 'satellite' | 'streets'

export type LayerReport =
  | { state: 'loading' }
  | { state: 'ready'; bytes: number; downloadMs: number; renderMs: number }
  | { state: 'error'; message: string }
