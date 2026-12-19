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

export interface LayerStyle {
  color: string
  fillOpacity: number
  dashed?: boolean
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
