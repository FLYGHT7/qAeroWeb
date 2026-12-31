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

export const openFreeMapStyles = ['liberty', 'bright', 'positron', 'dark', 'fiord'] as const
export type OpenFreeMapStyle = typeof openFreeMapStyles[number]

/** `none` is only a background color. */
export const basemaps = ['streets', 'satellite', ...openFreeMapStyles, 'none'] as const
export type BasemapName = typeof basemaps[number]

export const outlines = ['none', 'solid', 'dashed'] as const
export type Outline = typeof outlines[number]

/** Thickness of the lines, in pixels, and what each layer has until one is chosen. */
export const lineWidth = { minimum: 0.5, maximum: 20, line: 1.5, outline: 2 }

export const layerIcons = ['plane', 'helicopter', 'tower', 'water', 'plant', 'wind', 'energy'] as const
export type LayerIcon = typeof layerIcons[number]

/** Symbols for aeronautical charts. Each one is an SVG with its name in `apps/web/src/chart-icons`. */
export const chartIcons = [
  'civil-aerodrome', 'military-aerodrome', 'emergency-aerodrome', 'heliport', 'rvr-site', 'windsock', 'ndb', 'vor', 'dme',
  'vor-dme', 'tacan', 'vortac', 'marker-beacon', 'compulsory-intersection', 'request-intersection', 'compulsory-fly-by',
  'request-fly-by', 'request-fly-over', 'compulsory-met-report', 'request-met-report', 'faf', 'vdp', 'mapt', 'obstacle',
  'lighted-obstacle', 'obstacle-group', 'lighted-obstacle-group', 'wind-turbine', 'tree',
] as const
export type ChartIcon = typeof chartIcons[number]
export const isChartIcon = (icon: unknown): icon is ChartIcon => (chartIcons as readonly unknown[]).includes(icon)

/** An SVG uploaded to the project, by its id. */
export type CustomIcon = `svg:${string}`
/** What a marker can show. */
export type MarkerIcon = LayerIcon | ChartIcon | CustomIcon
export const customIconId = (icon: MarkerIcon | undefined) => icon?.startsWith('svg:') ? icon.slice(4) : undefined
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
  /** Icon of its markers. If missing, the one of the layer. */
  icon?: MarkerIcon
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
  /** Thickness of the lines and of the polygon borders, in pixels. */
  lineWidth?: number
  /** Symbol inside the markers, or an SVG that is drawn whole. With `by`, a value can have its own. */
  icon?: MarkerIcon
  /** Color for `param(outline)` in the SVGs. Without it, each part keeps its own. */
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
  /** The attributes that are not shown. They are still in its data. */
  hiddenFields: string[]
  /** Whoever sees the layer can open its attribute table. */
  table: boolean
  /** The id of its group. The layers of a group are always next to each other. */
  group: string | null
}

/** Layers that go into a group, out of any (`null`) or into a new one with that name. */
export type Regroup = { layers: string[] } & ({ to: string | null } | { name: string })

export interface LayerGroup {
  id: string
  name: string
}

/** How long a deleted project can be restored. */
export const recycleBinDays = 30

export interface DeletedProject {
  slug: string
  name: string
  /** Days until it is deleted for good, counting today. */
  daysLeft: number
}

export interface ProjectSummary {
  slug: string
  name: string
  access: Access
}

/** Characters of the password that opens a project. */
export const minimumMapPassword = 8

export interface ViewerProject extends ProjectSummary {
  bounds: Bounds
  /** Admin, or the WebEditor account that created it: can delete it and make it public. */
  canManage: boolean
  /** It can be viewed without an account by whoever knows its password. Never together with `public`. */
  hasPassword: boolean
  /** Anyone can view it without an account. */
  public: boolean
  /** Shown when the project opens. Empty if there is none, or if it is hidden and the account cannot edit. */
  notice: string
  /** Whether the notice is shown. Its text is kept when it is not. */
  noticeShown: boolean
  /** The basemap it opens with. */
  basemap: BasemapName
  /** Color of the map when it opens without a basemap. */
  background: string
  /** Color of the chosen feature on the map. */
  selectionColor: string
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
