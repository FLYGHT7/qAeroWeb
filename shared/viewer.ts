export type Bounds = [west: number, south: number, east: number, north: number]
export type Role = 'admin' | 'web_editor' | 'viewer'
export type Access = 'view' | 'edit'

export interface SessionUser {
  id: string
  name: string
  role: Role
}

export interface Account extends SessionUser {
  email: string
  active: boolean
}

export interface ProjectMember {
  id: string
  name: string
  email: string
  access: Access
}

export interface ValueColor {
  /** El valor como texto: el número 5 y el texto "5" son el mismo. */
  value: string
  color: string
}

export interface LayerStyle {
  /** Con `by`, es el color de los valores que no están en la lista. */
  color: string
  fillOpacity: number
  dashed?: boolean
  by?: { field: string; colors: ValueColor[] }
}

/** Atributo de una capa con sus valores más frecuentes. */
export interface LayerField {
  name: string
  /** Cuántos valores distintos tiene, aunque no estén todos en `values`. */
  total: number
  values: { value: string; features: number }[]
}

export interface LayerSummary {
  id: string
  name: string
  visible: boolean
  style: LayerStyle
}

export interface ProjectSummary {
  slug: string
  name: string
  access: Access
}

export interface ViewerProject extends ProjectSummary {
  bounds: Bounds
  layers: LayerSummary[]
}

export interface ImportedLayer {
  id: string
  name: string
  features: number
  /** Geometrías inválidas que se corrigieron. */
  repaired: number
  /** Elementos sin una geometría que se pueda dibujar. */
  skipped: number
  bounds: Bounds
}

export interface ImportResult {
  project: ViewerProject
  layers: ImportedLayer[]
  crs: string
  warnings: string[]
}
