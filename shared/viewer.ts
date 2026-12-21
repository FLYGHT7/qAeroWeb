export type Bounds = [west: number, south: number, east: number, north: number]
export type Role = 'admin' | 'web_editor' | 'viewer'
export type Access = 'view' | 'edit'

export interface SessionUser {
  id: string
  name: string
  role: Role
  /** What is left to finish signing in. Until then, the API gives nothing else. */
  pending: 'code' | 'password' | 'setup' | null
}

export interface Account extends Omit<SessionUser, 'pending'> {
  email: string
  active: boolean
  /** An account awaiting migration from the previous signup flow. */
  requested: boolean
  twoFactor: boolean
  /** An Admin requires two-step verification even when this account is a Viewer. */
  requireTwoFactor: boolean
}

export interface AdminOverview {
  accounts: Account[]
  projects: number
  publicProjects: number
  layers: number
}

export interface TemporaryAccount extends Account {
  /** Returned only when a new temporary password is issued. */
  temporaryPassword: string
}

export interface TwoFactorStatus {
  enabled: boolean
  required: boolean
  /** Unused recovery codes. */
  recoveryCodes: number
}

export interface TwoFactorSetup {
  secret: string
  /** What the authenticator app reads from the QR code. */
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
  /** The value as text: the number 5 and the text "5" are the same. */
  value: string
  color: string
  /** Legend text. If missing, the value is shown. */
  label?: string
}

export interface LayerStyle {
  /** With `by`, the color of the values that are not in the list. */
  color: string
  fillOpacity: number
  /** Polygon border. Lines are always drawn: solid or dashed. */
  outline: Outline
  /** Symbol inside the markers. */
  icon?: LayerIcon
  by?: { field: string; colors: ValueColor[] }
}

/** A layer attribute with its most frequent values. */
export interface LayerField {
  name: string
  /** How many different values it has, even if not all are in `values`. */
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
  /** Admin, or the WebEditor account that created it: can delete it and make it public. */
  canManage: boolean
  /** Anyone can view it without an account. */
  public: boolean
  /** Shown when the project opens. Empty if there is none. */
  notice: string
  layers: LayerSummary[]
}

export interface ImportedLayer {
  id: string
  name: string
  features: number
  /** Invalid geometries that were fixed. */
  repaired: number
  /** Features without a geometry that can be drawn. */
  skipped: number
  bounds: Bounds
}

export interface ImportResult {
  project: ViewerProject
  layers: ImportedLayer[]
  crs: string
  warnings: string[]
}
