import type {
  Access, Account, AdminOverview, BasemapName, Bounds, DeletedProject, ImportResult, LayerField, LayerSummary, ProjectIcon, ProjectMember, ProjectSummary, Regroup, Role,
  SessionUser, TemporaryAccount, TwoFactorSetup, TwoFactorStatus, ViewerProject,
} from '../../../shared/viewer.ts'
import { getLanguage, t } from './language.ts'
import type { Comment, CommentGeometry } from '../../../shared/viewer.ts'

export class ApiError extends Error {
  readonly status: number
  /** The file does not say which coordinate system it uses. */
  readonly needsEpsg: boolean
  /** The project opens with a password. */
  readonly needsPassword: boolean

  constructor(status: number, message: string, needsEpsg = false, needsPassword = false) {
    super(message)
    this.status = status
    this.needsEpsg = needsEpsg
    this.needsPassword = needsPassword
  }
}

let onSessionLost = () => {}
/** Called when the API answers that the session is gone. */
export function watchSession(listener: () => void) {
  onSessionLost = listener
}

async function call(path: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers)
  headers.set('Accept-Language', getLanguage())
  const res = await fetch(path, { ...options, headers })
  if (res.ok) return res
  if (res.status === 401 && path !== '/api/auth/login') onSessionLost()
  const body: { error?: string; needsEpsg?: boolean; needsPassword?: boolean } | null = await res.json().catch(() => null)
  throw new ApiError(res.status, body?.error ?? t('The viewer API did not respond as expected.'), body?.needsEpsg, body?.needsPassword)
}

const read = async <T>(path: string, signal?: AbortSignal): Promise<T> => (await call(path, { signal })).json()

async function write<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await call(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return res.status === 204 || res.status === 202 ? undefined as T : res.json()
}

const projectPath = (slug: string) => `/api/projects/${encodeURIComponent(slug)}`

export const getConfig = () => read<{ cesiumToken: string }>('/api/config')
export const getSession = (signal: AbortSignal) => read<{ user: SessionUser | null }>('/api/auth/session', signal)
export const login = (email: string, password: string) =>
  write<{ user: SessionUser }>('POST', '/api/auth/login', { email, password })
export const register = (account: { name: string; email: string; password: string }) =>
  write<void>('POST', '/api/auth/register', account)
export const logout = () => write<void>('POST', '/api/auth/logout')
export const changeName = (name: string) => write<void>('POST', '/api/auth/name', { name })
export const changePassword = (current: string, password: string) =>
  write<void>('POST', '/api/auth/password', { current, password })

export const sendCode = (code: string) => write<{ user: SessionUser }>('POST', '/api/auth/code', { code })
export const getTwoFactor = (signal: AbortSignal) => read<TwoFactorStatus>('/api/auth/two-factor', signal)
export const startTwoFactor = (password?: string) => write<TwoFactorSetup>('POST', '/api/auth/two-factor/setup', { password })
export const enableTwoFactor = (code: string) => write<{ recoveryCodes: string[] }>('POST', '/api/auth/two-factor/enable', { code })
export const disableTwoFactor = (password: string) => write<void>('POST', '/api/auth/two-factor/disable', { password })

export const listProjects = (signal: AbortSignal) => read<ProjectSummary[]>('/api/projects', signal)
export const getProject = (slug: string, signal?: AbortSignal) => read<ViewerProject>(projectPath(slug), signal)
export const createProject = (name: string, bounds: Bounds) => write<ViewerProject>('POST', '/api/projects', { name, bounds })
export const updateProject = (slug: string, changes: { name: string; bounds: Bounds; notice: string; noticeShown: boolean; basemap: BasemapName; background?: string; selectionColor: string; public?: boolean; password?: string | null }) =>
  write<ViewerProject>('PATCH', projectPath(slug), changes)

/** The browser remembers it with a cookie. */
export const unlockProject = (slug: string, password: string) => write<void>('POST', `${projectPath(slug)}/unlock`, { password })
export const deleteProject = (slug: string) => write<void>('DELETE', projectPath(slug))
export const listDeletedProjects = (signal: AbortSignal) => read<DeletedProject[]>('/api/recycle-bin', signal)
export const restoreProject = (slug: string) => write<ViewerProject>('POST', `/api/recycle-bin/${encodeURIComponent(slug)}/restore`)

const layerPath = (slug: string, id: string) => `${projectPath(slug)}/layers/${encodeURIComponent(id)}`

export const getLayer = (slug: string, id: string, signal: AbortSignal) => call(`${layerPath(slug, id)}/geojson`, { signal })
export const getFields = (slug: string, id: string, signal: AbortSignal) =>
  read<LayerField[]>(`${layerPath(slug, id)}/fields`, signal)
export const getAttributes = (slug: string, id: string, signal: AbortSignal) => read<string[]>(`${layerPath(slug, id)}/attributes`, signal)
export const updateLayer = (slug: string, id: string, changes: Partial<Omit<LayerSummary, 'id' | 'group' | 'shapes'>>) =>
  write<ViewerProject>('PATCH', layerPath(slug, id), changes)

/** Deletes the layers one by one and stops at the first error. One that somebody else already deleted is not an error. */
export async function deleteLayers(slug: string, ids: Iterable<string>, onDeleted: (project: ViewerProject) => void) {
  for (const id of ids) {
    onDeleted(await write<ViewerProject>('DELETE', layerPath(slug, id)).catch((error) => {
      if (error instanceof ApiError && error.status === 404) return getProject(slug)
      throw error
    }))
  }
}

/** `ids` is the order with the layers of `group` already in their place. */
export const orderLayers = (slug: string, ids: string[], group?: Regroup) =>
  write<ViewerProject>('PUT', `${projectPath(slug)}/layers/order`, { ids, group })
export const renameGroup = (slug: string, id: string, name: string) =>
  write<ViewerProject>('PATCH', `${projectPath(slug)}/groups/${id}`, { name })
export async function importFile(slug: string, file: File, epsg: string): Promise<ImportResult> {
  const query = new URLSearchParams({ name: file.name, ...(epsg && { epsg }) })
  const res = await call(`${projectPath(slug)}/imports?${query}`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
  })
  return res.json()
}

const iconsPath = (slug: string) => `${projectPath(slug)}/icons`

export const getIcon = (slug: string, id: string) => read<{ svg: string }>(`${iconsPath(slug)}/${id}`)
export const listIcons = (slug: string, signal: AbortSignal) => read<(ProjectIcon & { svg: string })[]>(iconsPath(slug), signal)
export const deleteIcon = (slug: string, id: string) => write<ViewerProject>('DELETE', `${iconsPath(slug)}/${id}`)
export async function uploadIcons(slug: string, icons: readonly { name: string; svg: string }[]): Promise<ViewerProject> {
  // As bytes: together they exceed the limit for JSON.
  const res = await call(iconsPath(slug), {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: JSON.stringify({ icons }),
  })
  return res.json()
}

const commentsPath = (slug: string) => `${projectPath(slug)}/comments`

export const listComments = (slug: string, signal: AbortSignal) => read<Comment[]>(commentsPath(slug), signal)
export const addComment = (slug: string, geometry: CommentGeometry, text: string) =>
  write<Comment>('POST', commentsPath(slug), { geometry, text })
export const updateComment = (slug: string, id: string, text: string) => write<Comment>('PATCH', `${commentsPath(slug)}/${id}`, { text })
export const deleteComment = (slug: string, id: string) => write<void>('DELETE', `${commentsPath(slug)}/${id}`)

export const listMembers = (slug: string, signal: AbortSignal) => read<ProjectMember[]>(`${projectPath(slug)}/access`, signal)
export const addMember = (slug: string, email: string, access: Access) =>
  write<ProjectMember>('POST', `${projectPath(slug)}/access`, { email, access })
export const removeMember = (slug: string, id: string) => write<void>('DELETE', `${projectPath(slug)}/access/${id}`)

type AccountChanges = { role?: Role; active?: boolean; requireTwoFactor?: boolean; resetTwoFactor?: true }

export const getAdminOverview = (signal: AbortSignal) => read<AdminOverview>('/api/users/overview', signal)
export const createAccount = (account: { name?: string; email: string; role: Role; requireTwoFactor: boolean }) =>
  write<TemporaryAccount>('POST', '/api/users', account)
export const updateAccount = (id: string, changes: AccountChanges) =>
  write<Account>('PATCH', `/api/users/${id}`, changes)
export const resetAccountPassword = (id: string, changes: AccountChanges) =>
  write<TemporaryAccount>('PATCH', `/api/users/${id}`, { ...changes, generatePassword: true })
