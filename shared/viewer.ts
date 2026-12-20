export type Bounds = [west: number, south: number, east: number, north: number]
export type Role = 'admin' | 'web_editor' | 'viewer'
export type Access = 'view' | 'edit'

export interface SessionUser {
  id: string
  name: string
  role: Role
  /** Lo que falta para terminar de entrar. Hasta entonces, la API no le da nada más. */
  pending: 'code' | 'password' | 'setup' | null
}

export interface Account extends Omit<SessionUser, 'pending'> {
  email: string
  active: boolean
  /** Se registró y espera la aprobación de un Admin. */
  requested: boolean
  twoFactor: boolean
}

export interface TwoFactorStatus {
  enabled: boolean
  /** Códigos de recuperación sin usar. */
  recoveryCodes: number
}

export interface TwoFactorSetup {
  secret: string
  /** Lo que lee la app de códigos desde el QR. */
  uri: string
}

export interface ProjectMember {
  id: string
  name: string
  email: string
  access: Access
}

export const outlines = ['none', 'solid', 'dashed'] as const
export type Outline = typeof outlines[number]

export const layerIcons = ['plane', 'helicopter', 'tower', 'water', 'plant', 'wind', 'energy'] as const
export type LayerIcon = typeof layerIcons[number]

export interface ValueColor {
  /** El valor como texto: el número 5 y el texto "5" son el mismo. */
  value: string
  color: string
  /** Texto de la leyenda. Si falta, se muestra el valor. */
  label?: string
}

export interface LayerStyle {
  /** Con `by`, es el color de los valores que no están en la lista. */
  color: string
  fillOpacity: number
  /** Borde de los polígonos. Las líneas se dibujan siempre: continuas o discontinuas. */
  outline: Outline
  /** Símbolo dentro de los marcadores. */
  icon?: LayerIcon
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
  /** Admin, o la cuenta WebEditor que lo creó: puede borrarlo y hacerlo público. */
  canManage: boolean
  /** Cualquiera puede consultarlo sin cuenta. */
  public: boolean
  /** Se muestra al abrir el proyecto. Vacío si no tiene. */
  notice: string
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
