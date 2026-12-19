import type {
  Access, Account, Bounds, ProjectMember, ProjectSummary, Role, SessionUser, ViewerProject,
} from '../../../shared/viewer.ts'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onSessionLost = () => {}
/** Se llama cuando la API responde que ya no hay sesión. */
export function watchSession(listener: () => void) {
  onSessionLost = listener
}

async function call(path: string, options: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, options)
  if (res.ok) return res
  if (res.status === 401 && path !== '/api/auth/login') onSessionLost()
  const body: { error?: string } | null = await res.json().catch(() => null)
  throw new ApiError(res.status, body?.error ?? 'No se pudo consultar la API del visor.')
}

const read = async <T>(path: string, signal?: AbortSignal): Promise<T> => (await call(path, { signal })).json()

async function write<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await call(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return res.status === 204 ? undefined as T : res.json()
}

const projectPath = (slug: string) => `/api/projects/${encodeURIComponent(slug)}`

export const getSession = (signal: AbortSignal) => read<{ user: SessionUser | null }>('/api/auth/session', signal)
export const login = (email: string, password: string) =>
  write<{ user: SessionUser }>('POST', '/api/auth/login', { email, password })
export const logout = () => write<void>('POST', '/api/auth/logout')
export const changePassword = (current: string, password: string) =>
  write<void>('POST', '/api/auth/password', { current, password })

export const listProjects = (signal: AbortSignal) => read<ProjectSummary[]>('/api/projects', signal)
export const getProject = (slug: string, signal: AbortSignal) => read<ViewerProject>(projectPath(slug), signal)
export const createProject = (name: string, bounds: Bounds) => write<ViewerProject>('POST', '/api/projects', { name, bounds })
export const updateProject = (slug: string, changes: { name: string; bounds: Bounds; visible?: Record<string, boolean> }) =>
  write<ViewerProject>('PATCH', projectPath(slug), changes)
export const getLayer = (slug: string, id: string, signal: AbortSignal) =>
  call(`${projectPath(slug)}/layers/${encodeURIComponent(id)}/geojson`, { signal })

export const listMembers = (slug: string, signal: AbortSignal) => read<ProjectMember[]>(`${projectPath(slug)}/access`, signal)
export const addMember = (slug: string, email: string, access: Access) =>
  write<ProjectMember>('POST', `${projectPath(slug)}/access`, { email, access })
export const removeMember = (slug: string, id: string) => write<void>('DELETE', `${projectPath(slug)}/access/${id}`)

export const listAccounts = (signal: AbortSignal) => read<Account[]>('/api/users', signal)
export const createAccount = (account: { name: string; email: string; role: Role; password: string }) =>
  write<Account>('POST', '/api/users', account)
export const updateAccount = (id: string, changes: { role?: Role; active?: boolean; password?: string }) =>
  write<Account>('PATCH', `/api/users/${id}`, changes)
