import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ImportResult, ProjectSummary, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { AccountPanel, Login, UsersPanel } from './AccountPanels.tsx'
import { ApiError, getProject, getSession, listProjects, watchSession } from './api.ts'
import type { Basemap, LayerReport, MapHandle, MapMode } from './map-types.ts'
import { NewProjectPanel, ProjectPanel } from './ProjectPanels.tsx'

const MapView = lazy(() => import('./MapView.tsx'))
const number = new Intl.NumberFormat('es', { maximumFractionDigits: 1 })
const seconds = (ms: number) => `${number.format(ms / 1000)} s`

/** Solo hay un panel abierto a la vez. */
type PanelName = 'layers' | 'project' | 'new' | 'account' | 'users' | null

function ProjectMap({ project, user, panel, setPanel, map, onSaved }: {
  project: ViewerProject; user: SessionUser; panel: PanelName; setPanel: (panel: PanelName) => void
  map: RefObject<MapHandle | null>; onSaved: (project: ViewerProject) => void
}) {
  // Guardar otro encuadre no debe mover el mapa abierto.
  const [initialBounds] = useState(project.bounds)
  const [mode, setMode] = useState<MapMode>('2D')
  const [basemap, setBasemap] = useState<Basemap>('satellite')
  const [basemapError, setBasemapError] = useState('')
  const [mapError, setMapError] = useState('')
  const [enabled, setEnabled] = useState(() => new Set(project.layers.filter((layer) => layer.visible).map(({ id }) => id)))
  const [reports, setReports] = useState<Record<string, LayerReport>>({})
  const onLayerReport = useCallback((id: string, report: LayerReport) => {
    setReports((current) => ({ ...current, [id]: report }))
  }, [])

  function toggle(id: string, checked: boolean) {
    setEnabled((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function imported({ project: next, layers }: ImportResult) {
    onSaved(next)
    setEnabled((current) => new Set([...current, ...layers.map(({ id }) => id)]))
  }

  return (
    <>
      <Suspense fallback={<p className="notice status-center" role="status">Cargando mapa…</p>}>
        <MapView
          slug={project.slug} initialBounds={initialBounds} layers={project.layers} map={map} enabled={enabled} mode={mode} basemap={basemap}
          onLayerReport={onLayerReport} onBasemapError={setBasemapError} onMapError={setMapError}
        />
      </Suspense>
      <div className="map-controls">
        <div className="glass control-group" role="group" aria-label="Vista del mapa">
          {(['2D', '3D'] as const).map((value) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>
          ))}
        </div>
        <div className="glass control-group" role="group" aria-label="Mapa base">
          <button type="button" aria-pressed={basemap === 'satellite'} onClick={() => setBasemap('satellite')}>Satélite</button>
          <button type="button" aria-pressed={basemap === 'streets'} onClick={() => setBasemap('streets')}>Calles</button>
        </div>
        <button
          type="button" className="glass layers-button" aria-expanded={panel === 'layers'} aria-controls="layers"
          onClick={() => setPanel(panel === 'layers' ? null : 'layers')}
        >{panel === 'layers' ? 'Ocultar Layers' : 'Mostrar Layers'}</button>
        {project.access === 'edit' && (
          <button
            type="button" className="glass layers-button" aria-expanded={panel === 'project'}
            onClick={() => setPanel(panel === 'project' ? null : 'project')}
          >Proyecto</button>
        )}
      </div>
      {panel === 'project' && project.access === 'edit' && (
        <ProjectPanel
          project={project} user={user} map={map} onClose={() => setPanel(null)} onSaved={onSaved} onImported={imported}
        />
      )}
      <aside className="glass layers" id="layers" aria-label="Layers" hidden={panel !== 'layers'}>
        <h2>Layers</h2>
        {project.layers.length === 0 && <p className="empty">Este proyecto aún no tiene capas.</p>}
        <ul>
          {project.layers.map((layer) => {
            const report = reports[layer.id]
            const visible = enabled.has(layer.id)
            return (
              <li key={layer.id}>
                <label>
                  <input type="checkbox" checked={visible} onChange={(event) => toggle(layer.id, event.currentTarget.checked)} />
                  <span className="swatch" style={{ backgroundColor: layer.style.color }} aria-hidden="true" />
                  {layer.name}
                </label>
                {visible && report?.state === 'loading' && <small role="status">Cargando…</small>}
                {visible && report?.state === 'error' && (
                  <small className="error" role="alert">{report.message} Desactiva y vuelve a activar la capa para reintentar.</small>
                )}
                {visible && report?.state === 'ready' && (
                  <small>{number.format(report.bytes / 1000)} kB · Descarga {seconds(report.downloadMs)} · Dibujada en {seconds(report.renderMs)}</small>
                )}
              </li>
            )
          })}
        </ul>
      </aside>
      {(mapError || basemapError) && <p className="notice map-notice" role="status">{mapError || basemapError}</p>}
    </>
  )
}

function Workspace({ user, onLogout, onOwnChange }: {
  user: SessionUser; onLogout: () => void; onOwnChange: () => void
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [slug, setSlug] = useState('')
  const [project, setProject] = useState<ViewerProject | null>(null)
  const [panel, setPanel] = useState<PanelName>('layers')
  const [error, setError] = useState('')
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const [reload, setReload] = useState(0)
  const map = useRef<MapHandle | null>(null)
  const canCreate = user.role !== 'viewer'

  useEffect(() => {
    const abort = new AbortController()
    setCatalogLoaded(false)
    void listProjects(abort.signal).then((entries) => {
      if (abort.signal.aborted) return
      setProjects(entries)
      setCatalogLoaded(true)
      setSlug((current) => entries.find((entry) => entry.slug === current)?.slug ??
        entries.find((entry) => entry.slug === 'santa-rosa')?.slug ?? entries[0]?.slug ?? '')
    }).catch(() => {
      if (!abort.signal.aborted) setError('No se pudieron cargar los proyectos. Comprueba que la API y PostgreSQL estén activos.')
    })
    return () => abort.abort()
  }, [reload])

  useEffect(() => {
    setProject(null)
    setError('')
    if (!slug) return
    const abort = new AbortController()
    void getProject(slug, abort.signal).then((entry) => {
      if (!abort.signal.aborted) setProject(entry)
    }).catch((reason) => {
      if (abort.signal.aborted) return
      setError(reason instanceof ApiError && reason.status === 404
        ? 'Este proyecto ya no está disponible para tu cuenta.'
        : 'No se pudo cargar el proyecto. Comprueba que la API y PostgreSQL estén activos.')
    })
    return () => abort.abort()
  }, [slug, reload])

  function saved(next: ViewerProject) {
    setProject(next)
    setProjects((current) => current.map((entry) => entry.slug === next.slug ? { ...entry, name: next.name } : entry))
  }

  function created(next: ViewerProject) {
    setProjects((current) => [...current, next])
    setSlug(next.slug)
    setPanel('project')
  }

  const toggle = (name: PanelName) => setPanel(panel === name ? null : name)

  return (
    <main className="viewer">
      <header className="glass header">
        <h1>Fligh7 · Visor web</h1>
        {projects.length > 0 && (
          <label className="project-select">
            <span>Proyecto</span>
            <select value={slug} onChange={(event) => setSlug(event.currentTarget.value)}>
              {projects.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
            </select>
          </label>
        )}
        <div className="header-actions">
          {canCreate && <button type="button" aria-expanded={panel === 'new'} onClick={() => toggle('new')}>Nuevo</button>}
          <button type="button" aria-expanded={panel === 'account' || panel === 'users'} onClick={() => toggle('account')}>Cuenta</button>
        </div>
      </header>
      {error ? (
        <div className="notice status-center" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setReload((current) => current + 1)}>Actualizar</button>
        </div>
      ) : project?.slug === slug ? (
        <ProjectMap key={project.slug} project={project} user={user} panel={panel} setPanel={setPanel} map={map} onSaved={saved} />
      ) : (
        <p className="notice status-center" role="status">
          {!catalogLoaded || slug ? 'Cargando proyecto…'
            : canCreate ? 'Aún no tienes proyectos. Crea el primero con Nuevo.' : 'Aún no han compartido proyectos contigo.'}
        </p>
      )}
      {panel === 'new' && canCreate && (
        <NewProjectPanel currentView={() => map.current?.readView() ?? null} onClose={() => setPanel(null)} onCreated={created} />
      )}
      {panel === 'account' && (
        <AccountPanel user={user} onClose={() => setPanel(null)} onLogout={onLogout} onOpenUsers={() => setPanel('users')} />
      )}
      {panel === 'users' && user.role === 'admin' && (
        <UsersPanel user={user} onClose={() => setPanel(null)} onOwnChange={onOwnChange} />
      )}
    </main>
  )
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [check, setCheck] = useState(0)

  useEffect(() => {
    watchSession(() => setUser(null))
    const abort = new AbortController()
    setFailed(false)
    void getSession(abort.signal).then((session) => {
      if (!abort.signal.aborted) setUser(session.user)
    }).catch(() => {
      if (!abort.signal.aborted) setFailed(true)
    })
    return () => abort.abort()
  }, [check])

  const recheck = () => setCheck((current) => current + 1)
  if (failed && !user) {
    return (
      <main className="login">
        <div className="notice" role="alert">
          <p>No hay conexión con la API del visor.</p>
          <button type="button" onClick={recheck}>Reintentar</button>
        </div>
      </main>
    )
  }
  if (user === undefined) return <main className="login"><p className="notice" role="status">Cargando…</p></main>
  if (!user) return <Login onLogin={setUser} />
  // La clave descarta todo lo cargado al cambiar de cuenta o de rol.
  return <Workspace key={`${user.id}:${user.role}`} user={user} onLogout={() => setUser(null)} onOwnChange={recheck} />
}
