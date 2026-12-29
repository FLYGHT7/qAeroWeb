export type Bounds = [west: number, south: number, east: number, north: number]
export type Role = 'admin' | 'web_editor' | 'commentator' | 'viewer'
/** What an account can do in a project. Each one includes the ones before it. */
export const accessLevels = ['view', 'comment', 'edit'] as const
export type Access = typeof accessLevels[number]
/** The roles that change projects always need two-step verification. */
export const isEditorRole = (role: Role) => role === 'admin' || role === 'web_editor'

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
  /** An Admin requires two-step verification even when the role does not. */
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
  /** What it was given. Whether a shared project can be commented on depends on the role. */
  access: Exclude<Access, 'comment'>
}

export const outlines = ['none', 'solid', 'dashed'] as const
export type Outline = typeof outlines[number]

export const layerIcons = ['plane', 'helicopter', 'tower', 'water', 'plant', 'wind', 'energy'] as const
export type LayerIcon = typeof layerIcons[number]

/** An SVG uploaded to the project, by its id. */
export type CustomIcon = `svg:${string}`
export const customIconId = (icon: LayerIcon | CustomIcon | undefined) => icon?.startsWith('svg:') ? icon.slice(4) : undefined
export const isCustomIcon = (icon: unknown): icon is CustomIcon =>
  typeof icon === 'string' && /^svg:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(icon)

export const maximumIconBytes = 128 * 1024
export const maximumIcons = 100

export interface ProjectIcon {
  id: string
  name: string
}

export interface ValueColor {
  /** The value as text: the number 5 and the text "5" are the same. */
  value: string
  color: string
  /** Legend text. If missing, the value is shown. */
  label?: string
}

export const labelFonts = ['sans', 'serif', 'mono'] as const
export type LabelFont = typeof labelFonts[number]

export const halos = ['none', 'thin', 'wide'] as const
export type Halo = typeof halos[number]

/** Text size of the labels, in pixels. */
export const labelSize = { minimum: 8, maximum: 40 }
/** Labels drawn in a layer. With many more, the browser runs out of memory. */
export const maximumLabels = 5000

export interface LayerLabel {
  /** The attribute written next to each feature. */
  field: string
  font: LabelFont
  size: number
  color: string
  /** Border around the letters, so that they can be read on any background. */
  halo: Halo
  haloColor: string
}

export interface LayerStyle {
  /** With `by`, the color of the values that are not in the list. */
  color: string
  fillOpacity: number
  /** Polygon border. Lines are always drawn: solid or dashed. */
  outline: Outline
  /** Symbol inside the markers, or an uploaded SVG that is drawn whole. */
  icon?: LayerIcon | CustomIcon
  /** Color for `param(outline)` in an uploaded SVG. Without it, each part keeps its own. */
  iconOutline?: string
  by?: { field: string; colors: ValueColor[] }
  /** Without it, the layer has no labels. */
  label?: LayerLabel
}

/** A layer attribute with its most frequent values. */
export interface LayerField {
  name: string
  /** How many different values it has, even if not all are in `values`. */
  total: number
  values: { value: string; features: number }[]
}

/** What a feature is drawn as. */
export type Shape = 'point' | 'line' | 'polygon'

export interface LayerSummary {
  id: string
  name: string
  visible: boolean
  style: LayerStyle
  /** What its features are drawn as, in this order. Empty if it has none. */
  shapes: Shape[]
  /** The id of its group. The layers of a group are always next to each other. */
  group: string | null
}

export interface LayerGroup {
  id: string
  name: string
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
  /** In drawing order: the first one is on top. */
  layers: LayerSummary[]
  groups: LayerGroup[]
  /** The uploaded icons, by name. */
  icons: ProjectIcon[]
}

export type Position = [longitude: number, latitude: number]

export const maximumCommentText = 2000
/** Comments in a project. */
export const maximumComments = 1000

/** Points in all the strokes of a sketch. */
export const maximumSketchPoints = 1000

/** Where a comment is: a place, or the strokes of a sketch. */
export type CommentGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'MultiLineString'; coordinates: Position[][] }

export interface Comment {
  id: string
  author: { id: string; name: string }
  /** It can only be empty in a sketch. */
  text: string
  geometry: CommentGeometry
  createdAt: string
  editedAt: string | null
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
