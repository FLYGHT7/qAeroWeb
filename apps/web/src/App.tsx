import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ImportResult, ProjectSummary, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { ArrowDownToDot, Building2, CircleUser, FolderPlus, Info, Layers, Minus, Plus, RotateCcw, Ruler, SlidersHorizontal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AccountPanel, FinishLogin, Login, UsersPanel } from './AccountPanels.tsx'
import { ApiError, getProject, getSession, listProjects, watchSession } from './api.ts'
import { forgetNotices, markRead, NoticeDialog, wasRead } from './NoticeDialog.tsx'
import { FeaturePanel } from './FeaturePanel.tsx'
import type { Picked } from './FeaturePanel.tsx'
import { LayersPanel } from './LayersPanel.tsx'
import type { Basemap, Feature, LayerReport, MapHandle, MapMode, Position } from './map-types.ts'
import { NewProjectPanel, ProjectPanel } from './ProjectPanels.tsx'
import { ionToken } from './ion.ts'
import { RulerBar } from './RulerBar.tsx'
import { search } from './search.ts'
import { useMediaQuery } from './use-media-query.ts'

const MapView = lazy(() => import('./MapView.tsx'))

/** Solo hay un panel abierto a la vez. */
type PanelName = 'layers' | 'project' | 'new' | 'account' | 'users' | null

function ProjectMap({ project, user, panel, setPanel, map, picked, setPicked, onSaved, onDeleted }: {
  project: ViewerProject; user: SessionUser; panel: PanelName; setPanel: (panel: PanelName) => void
  map: RefObject<MapHandle | null>; picked: Picked | null; setPicked: (picked: Picked | null) => void
  onSaved: (project: ViewerProject) => void; onDeleted: () => void
}) {
  // Guardar otro encuadre no debe mover el mapa abierto.
  const [initialBounds] = useState(project.bounds)
  const [mode, setMode] = useState<MapMode>('2D')
  const [basemap, setBasemap] = useState<Basemap>('satellite')
  const [buildings, setBuildings] = useState(false)
  const [basemapError, setBasemapError] = useState('')
  const [mapError, setMapError] = useState('')
  const [enabled, setEnabled] = useState(() => new Set(project.layers.filter((layer) => layer.visible).map(({ id }) => id)))
  const [reports, setReports] = useState<Record<string, LayerReport>>({})
  const [noticeOpen, setNoticeOpen] = useState(() => project.notice !== '' && !wasRead(user.id, project.slug, project.notice))
  const onLayerReport = useCallback((id: string, report: LayerReport) => {
    setReports((current) => ({ ...current, [id]: report }))
  }, [])
  const onPick = useCallback((features: Feature[]) => setPicked(features.length ? { features, index: 0 } : null), [setPicked])
  const [ruler, setRuler] = useState<Position[] | null>(null)
  const addPoint = useCallback((point: Position) => setRuler((current) => current && [...current, point]), [])
  const closeFeature = useCallback(() => setPicked(null), [setPicked])

  // La ficha solo trata de lo que se ve: ocultar o eliminar una capa quita sus elementos.
  useEffect(() => {
    if (!picked) return
    const shown = picked.features.filter(({ layerId }) => enabled.has(layerId) && project.layers.some(({ id }) => id === layerId))
    if (shown.length === picked.features.length) return
    setPicked(shown.length ? { features: shown, index: Math.max(0, shown.indexOf(picked.features[picked.index])) } : null)
  }, [picked, enabled, project.layers, setPicked])

  const find = (query: string) =>
    search(query, project.layers.filter(({ id }) => enabled.has(id)), (id) => map.current?.propertiesOf(id) ?? [])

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

  const states = project.layers.filter(({ id }) => enabled.has(id)).map(({ id }) => reports[id]?.state)
  const layersNotice = panel === 'layers' ? ''
    : states.includes('error') ? 'Hay capas que no cargaron. Abre Layers para ver el motivo.'
      : states.includes('loading') ? 'Cargando capas…' : ''
  const notice = mapError || layersNotice || basemapError

  return (
    <>
      <Suspense fallback={<p className="notice status-center" role="status">Cargando mapa…</p>}>
        <MapView
          slug={project.slug} initialBounds={initialBounds} layers={project.layers} map={map} enabled={enabled} mode={mode} basemap={basemap}
          buildings={buildings}
          selected={picked ? picked.features[picked.index] : null} onPick={onPick}
          ruler={ruler} onRulerPoint={addPoint}
          onLayerReport={onLayerReport} onBasemapError={setBasemapError} onMapError={setMapError}
        />
      </Suspense>
      <div className="map-controls">
        <div className="glass control-group" role="group" aria-label="Vista del mapa">
          {(['2D', '3D'] as const).map((value) => (
            <button key={value} type="button" aria-pressed={mode === value}
              title={value === '3D' ? 'Inclina y gira con el botón derecho, Ctrl + arrastrar o dos dedos' : undefined} onClick={() => setMode(value)}>{value}</button>
          ))}
        </div>
        <div className="glass control-group" role="group" aria-label="Mapa base">
          <button type="button" aria-pressed={basemap === 'satellite'} onClick={() => setBasemap('satellite')}>Satélite</button>
          <button type="button" aria-pressed={basemap === 'streets'} onClick={() => setBasemap('streets')}>Calles</button>
        </div>
        <div className="glass control-group" role="group" aria-label="Encuadre">
          <button type="button" className="icon" aria-label="Acercar" title="Acercar" onClick={() => map.current?.zoom('in')}>
            <Plus aria-hidden size={16} />
          </button>
          <button type="button" className="icon" aria-label="Alejar" title="Alejar" onClick={() => map.current?.zoom('out')}>
            <Minus aria-hidden size={16} />
          </button>
          <button type="button" className="icon" aria-label="Vista inicial" title="Vista inicial" onClick={() => map.current?.show(project.bounds)}>
            <RotateCcw aria-hidden size={16} />
          </button>
          <button type="button" className="icon" aria-label="Medir distancia" title="Medir distancia" aria-pressed={ruler !== null}
            onClick={() => { setRuler(ruler ? null : []); closeFeature() }}>
            <Ruler aria-hidden size={16} />
          </button>
          {mode === '3D' && ionToken && (
            <button type="button" className="icon" aria-label="Edificios 3D" title="Edificios 3D" aria-pressed={buildings}
              onClick={() => setBuildings(!buildings)}>
              <Building2 aria-hidden size={16} />
            </button>
          )}
          {mode === '3D' && (
            <button type="button" className="icon" aria-label="Ver desde arriba" title="Ver desde arriba" onClick={() => map.current?.topView()}>
              <ArrowDownToDot aria-hidden size={16} />
            </button>
          )}
        </div>
        {project.notice && (
          <div className="glass control-group">
            <button type="button" className="icon" aria-label="Leer el aviso" title="Leer el aviso" onClick={() => setNoticeOpen(true)}>
              <Info aria-hidden size={16} />
            </button>
          </div>
        )}
      </div>
      {panel === 'project' && project.access === 'edit' && (
        <ProjectPanel
          project={project} user={user} map={map} onClose={() => setPanel(null)} onSaved={onSaved} onImported={imported} onDeleted={onDeleted}
        />
      )}
      {panel === 'layers' && (
        <LayersPanel
          layers={project.layers} enabled={enabled} reports={reports} showMetrics={user.role === 'admin'}
          find={find} onFound={(feature) => { setPicked({ features: [feature], index: 0 }); map.current?.goToFeature(feature) }}
          onToggle={toggle} onClose={() => setPanel(null)}
        />
      )}
      {picked && (
        <FeaturePanel
          picked={picked} layers={project.layers} onClose={closeFeature}
          onSelect={(index) => setPicked({ ...picked, index })}
        />
      )}
      {noticeOpen && project.notice && (
        <NoticeDialog project={project.name} notice={project.notice} onClose={() => {
          markRead(user.id, project.slug, project.notice)
          setNoticeOpen(false)
        }} />
      )}
      {ruler && (
        <RulerBar points={ruler} onUndo={() => setRuler(ruler.slice(0, -1))} onClear={() => setRuler([])} onClose={() => setRuler(null)} />
      )}
      {notice && !ruler && <p className="notice map-notice" role="status">{notice}</p>}
    </>
  )
}

function Workspace({ user, onLogout, onOwnChange }: {
  user: SessionUser; onLogout: () => void; onOwnChange: () => void
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [slug, setSlug] = useState('')
  const [project, setProject] = useState<ViewerProject | null>(null)
  const narrow = useMediaQuery('(max-width: 1099px)')
  // En pantallas angostas el panel tapa el mapa: se abre solo cuando se pide.
  const [panel, setPanel] = useState<PanelName>(() => narrow ? null : 'layers')
  const [picked, setPicked] = useState<Picked | null>(null)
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
    setPicked(null)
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

  function deleted() {
    const rest = projects.filter((entry) => entry.slug !== slug)
    setProjects(rest)
    setSlug(rest[0]?.slug ?? '')
    setPanel(null)
  }

  // En pantallas angostas la ficha ocupa el lugar del panel, que vuelve al cerrarla.
  const covered = narrow && picked !== null
  const open = covered ? null : panel
  function toggle(name: PanelName) {
    if (covered) setPicked(null)
    setPanel(open === name ? null : name)
  }
  const tool = (name: PanelName, label: string, Icon: LucideIcon, expanded = open === name) => (
    <button type="button" className="tool" aria-expanded={expanded} aria-label={label} title={label} onClick={() => toggle(name)}>
      <Icon aria-hidden size={16} /><span>{label}</span>
    </button>
  )
  const shown = project?.slug === slug && !error ? project : null
  const layout = ['viewer', panel && 'with-panel', picked && 'with-feature'].filter(Boolean).join(' ')

  return (
    <main className={layout}>
      <header className="glass header">
        <h1>FLYGHT7 · Visor web</h1>
        {projects.length > 0 && (
          <label className="project-select">
            <span>Proyecto</span>
            <select value={slug} onChange={(event) => setSlug(event.currentTarget.value)}>
              {projects.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
            </select>
          </label>
        )}
        <div className="header-actions">
          {canCreate && tool('new', 'Nuevo', FolderPlus)}
          {tool('account', 'Cuenta', CircleUser, open === 'account' || open === 'users')}
          {shown?.access === 'edit' && tool('project', 'Proyecto', SlidersHorizontal)}
          {shown && tool('layers', 'Layers', Layers)}
        </div>
      </header>
      {error ? (
        <div className="notice status-center" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setReload((current) => current + 1)}>Actualizar</button>
        </div>
      ) : shown ? (
        <ProjectMap
          key={shown.slug} project={shown} user={user} panel={panel} setPanel={setPanel} map={map}
          picked={picked} setPicked={setPicked} onSaved={saved} onDeleted={deleted}
        />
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
  if (!user) return <Login onLogin={(next) => { forgetNotices(); setUser(next) }} />
  if (user.pending) {
    return (
      <FinishLogin key={user.pending} user={user} step={user.pending} onVerified={setUser} onDone={recheck} onLogout={() => setUser(null)} />
    )
  }
  // La clave descarta todo lo cargado al cambiar de cuenta o de rol.
  return <Workspace key={`${user.id}:${user.role}`} user={user} onLogout={() => setUser(null)} onOwnChange={recheck} />
}
