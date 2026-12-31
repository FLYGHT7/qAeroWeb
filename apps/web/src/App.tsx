import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import { flushSync } from 'react-dom'
import { isEditorRole } from '../../../shared/viewer.ts'
import type { Comment, CommentGeometry, ProjectSummary, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { ArrowDownToDot, Building2, Check, CircleUser, FolderPlus, Info, Layers, LogIn, MessageSquare, Minus, Plus, RotateCcw, Ruler, Save, Shield, SlidersHorizontal } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AccountPanel, FinishLogin, Login } from './AccountPanels.tsx'
import { AdminPanel } from './AdminPanel.tsx'
import { AttributeTable } from './AttributeTable.tsx'
import { ApiError, deleteLayers, getProject, getSession, listProjects, watchSession } from './api.ts'
import { forgetNotices, markRead, NoticeDialog, wasRead } from './NoticeDialog.tsx'
import { CommentBar } from './CommentBar.tsx'
import { CommentsPanel } from './CommentsPanel.tsx'
import { addStroke, authorsOf, boundsOfComment } from './comments.ts'
import type { CommentDraft } from './comments.ts'
import { useComments } from './use-comments.ts'
import { savedPopup, savePopup } from './feature-place.ts'
import { FeaturePanel } from './FeaturePanel.tsx'
import type { Picked } from './FeaturePanel.tsx'
import { messageOf } from './forms.tsx'
import { MapPassword } from './MapPassword.tsx'
import { LayersPanel } from './LayersPanel.tsx'
import { savedSide, saveSide } from './layers-side.ts'
import type { Side } from './layers-side.ts'
import type { Basemap, Feature, LayerReport, MapHandle, MapMode, Position } from './map-types.ts'
import { honduras, NewProjectPanel, ProjectPanel, settingsForm } from './ProjectPanels.tsx'
import type { SaveState } from './ProjectPanels.tsx'
import { linkedProject, rememberProject } from './project-link.ts'
import { useIonToken } from './ion.ts'
import { BasemapControls } from './BasemapControls.tsx'
import { RulerBar } from './RulerBar.tsx'
import { search } from './search.ts'
import { drawnWith } from './symbology.ts'
import type { HiddenValues } from './symbology.ts'
import { useMediaQuery } from './use-media-query.ts'
import { useFileDrop } from './use-file-drop.ts'
import { useImports } from './use-imports.ts'
import { getLanguage, subscribe, t } from './language.ts'
import { LanguageButton } from './LanguageButton.tsx'

const MapView = lazy(() => import('./MapView.tsx'))

/** The panels go over the map, one at a time. */
const narrowScreen = '(max-width: 1099px)'
/** The part of the map that the attribute table covers. The same as `--map-bottom` in the styles. */
const tableHeight = 0.4

/** One of these is open at a time. The Layers panel is apart: it has its own side of the map. */
type PanelName = 'comments' | 'project' | 'new' | 'account' | 'admin' | null

/** What the map shows when there is no project to open. */
const emptyMap: ViewerProject = {
  slug: '', name: '', access: 'view', canManage: false, public: false, hasPassword: false, bounds: honduras, notice: '', noticeShown: true,
  basemap: 'streets', background: '#ffffff', selectionColor: '#00fafe', layers: [], groups: [], icons: [],
}

function ProjectMap({ project, hint = '', user, panel, setPanel, layersOpen, layersShown, setLayersOpen, side, onSide, map, picked, setPicked, popup, onPopup, removed, onRemove, saving, setSaveState, onSaved, onDeleted }: {
  project: ViewerProject; hint?: string; user: SessionUser | null; panel: PanelName; setPanel: (panel: PanelName) => void
  /** Open, the Layers panel may still be under another one. */
  layersOpen: boolean; layersShown: boolean; setLayersOpen: (open: boolean) => void; side: Side; onSide: (side: Side) => void
  map: RefObject<MapHandle | null>; picked: Picked | null; setPicked: (picked: Picked | null) => void
  /** The chosen feature goes in a popup beside it. */
  popup: boolean; onPopup: (popup: boolean) => void
  /** The layers that will be deleted on saving the project. */
  removed: ReadonlySet<string>; onRemove: (layerId: string, remove: boolean) => void
  saving: boolean; setSaveState: Dispatch<SetStateAction<SaveState>>
  onSaved: (project: ViewerProject) => void; onDeleted: () => void
}) {
  // Saving another view or basemap must not change the open map.
  const [initialBounds] = useState(project.bounds)
  const [mode, setMode] = useState<MapMode>('2D')
  const [basemap, setBasemap] = useState<Basemap>({ name: project.basemap, opacity: 1, color: project.background })
  const ionToken = useIonToken()
  const [buildings, setBuildings] = useState(false)
  const [basemapError, setBasemapError] = useState('')
  const [mapError, setMapError] = useState('')
  const [enabled, setEnabled] = useState(() => new Set(project.layers.filter((layer) => layer.visible).map(({ id }) => id)))
  const [opacities, setOpacities] = useState<Readonly<Record<string, number>>>({})
  const [hidden, setHidden] = useState<Readonly<Record<string, HiddenValues>>>({})
  const [unlabeled, setUnlabeled] = useState<ReadonlySet<string>>(new Set())
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const [reports, setReports] = useState<Record<string, LayerReport>>({})
  const noticeText = project.noticeShown ? project.notice : ''
  const [noticeOpen, setNoticeOpen] = useState(() => noticeText !== '' && !wasRead(user?.id, project.slug, noticeText))
  const onLayerReport = useCallback((id: string, report: LayerReport) => {
    setReports((current) => ({ ...current, [id]: report }))
  }, [])
  const onPick = useCallback((features: Feature[], at?: Position) => setPicked(features.length ? { features, index: 0, at } : null), [setPicked])
  const [ruler, setRuler] = useState<Position[] | null>(null)
  const addPoint = useCallback((point: Position) => setRuler((current) => current && [...current, point]), [])
  const narrow = useMediaQuery(narrowScreen)
  const docked = picked !== null && (narrow || !popup)
  const [table, setTable] = useState<string | null>(null)
  const tableLayer = project.layers.find((layer) => layer.id === table && layer.table && enabled.has(layer.id))
  const closeFeature = useCallback(() => setPicked(null), [setPicked])
  const canComment = user !== null && project.access !== 'view'
  const { comments: list, error: commentsError, load: loadComments } = useComments(project.slug, canComment)
  const [draft, setDraft] = useState<CommentDraft | null>(null)
  const [chosenComment, setChosenComment] = useState<string | null>(null)
  const [hiddenAuthors, setHiddenAuthors] = useState<ReadonlySet<string>>(new Set())
  const authors = useMemo(() => authorsOf(list), [list])
  const comments = useMemo(() => {
    const colors = new Map(authors.map(({ id, color }) => [id, color]))
    return list.filter(({ author }) => !hiddenAuthors.has(author.id)).map((comment) => ({ ...comment, color: colors.get(comment.author.id)! }))
  }, [list, authors, hiddenAuthors])
  const placed = useMemo((): CommentGeometry | null =>
    draft?.step === 'write' ? draft.geometry : draft?.step === 'sketch' ? { type: 'MultiLineString', coordinates: draft.strokes } : null, [draft])
  const commentMarks = useMemo(() => ({ comments, chosen: chosenComment, draft: placed }), [comments, chosenComment, placed])
  const placing = draft !== null && draft.step !== 'write'
  const placeComment = useCallback((point: Position) => setDraft({ step: 'write', geometry: { type: 'Point', coordinates: point }, text: '' }), [])
  const sketchStroke = useCallback((stroke: Position[]) => setDraft((current) => addStroke(current, stroke)), [])
  const cancelComment = useCallback(() => setDraft(null), [])
  /** Each author is like a layer: it can be turned off. */
  const showAuthor = (id: string, show: boolean) => setHiddenAuthors((current) => new Set(show ? [...current].filter((other) => other !== id) : [...current, id]))
  const onPickComment = useCallback((id: string) => {
    setPicked(null)
    setChosenComment(id)
    setPanel('comments')
  }, [setPicked, setPanel])

  // The feature panel only covers what is visible: hiding or deleting a layer, or hiding a value, removes its features.
  useEffect(() => {
    if (!picked) return
    const shown = picked.features.filter(({ layerId, properties }) => enabled.has(layerId)
      && project.layers.some(({ id, style }) => id === layerId && drawnWith(style, hidden[id])(properties)))
    if (shown.length === picked.features.length) return
    setPicked(shown.length ? { ...picked, features: shown, index: Math.max(0, shown.indexOf(picked.features[picked.index])) } : null)
  }, [picked, enabled, hidden, project.layers, setPicked])

  const find = (query: string) =>
    search(query, project.layers.filter(({ id }) => enabled.has(id)), (id) => map.current?.propertiesOf(id) ?? [], hidden)

  function toggle(ids: readonly string[], checked: boolean) {
    setEnabled((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  /** Turns a value of the legend on or off. `null` stands for the ones that are not in the list. */
  function toggleValue(id: string, field: string, value: string | null, checked: boolean) {
    setHidden((current) => {
      const values = new Set(current[id]?.field === field ? current[id].values : [])
      if (checked) values.delete(value)
      else values.add(value)
      return { ...current, [id]: { field, values } }
    })
  }

  function showLabels(id: string, shown: boolean) {
    setUnlabeled((current) => new Set(shown ? [...current].filter((other) => other !== id) : [...current, id]))
  }

  /** Shows an opacity that is not saved yet. Without it, the layer goes back to its own. */
  const tryOpacity = useCallback((id: string, opacity?: number) => {
    setOpacities(({ [id]: _, ...rest }) => opacity === undefined ? rest : { ...rest, [id]: opacity })
  }, [])

  const canEdit = user !== null && project.access === 'edit'
  const imports = useImports(project.slug, ({ project: next, layers }) => {
    onSaved(next)
    setEnabled((current) => new Set([...current, ...layers.map(({ id }) => id)]))
  })
  const dropping = useFileDrop(canEdit, (files) => {
    setLayersOpen(true)
    void imports.add(files)
  })
  const { dismiss } = imports
  // Closing the panel puts away the last result.
  useEffect(() => layersOpen ? dismiss : undefined, [layersOpen, dismiss])

  /** The layer is turned off until the project is saved. */
  function remove(id: string, removing: boolean) {
    toggle([id], !removing)
    onRemove(id, removing)
  }

  const goTo = (feature: Feature) => map.current?.goToFeature(feature, tableLayer ? tableHeight : 0)

  function openTable(id: string | null) {
    setTable(id)
    // The panel would cover it.
    if (id && narrow) setLayersOpen(false)
  }

  function closeTable() {
    setTable(null)
    document.getElementById(`table-of-${table}`)?.focus()
  }

  const states = project.layers.filter(({ id }) => enabled.has(id)).map(({ id }) => reports[id]?.state)
  const layersNotice = layersOpen ? ''
    : states.includes('error') ? t('Some layers did not load. Open Layers to see why.')
      : states.includes('loading') ? t('Loading layers…') : ''
  const importNotice = layersShown ? ''
    : imports.busy ? t('Importing {name}…', { name: imports.busy.name })
      : imports.failed.length ? t('Some files were not imported. Open Layers to see why.')
        : imports.waiting.length ? t('A file needs its EPSG code. Open Layers to enter it.') : ''
  const commentsNotice = commentsError && panel !== 'comments' ? t('The comments did not load. Open Comments to see why.') : ''
  const notice = mapError || importNotice || layersNotice || commentsNotice || basemapError || hint

  return (
    <>
      <Suspense fallback={<p className="notice status-center" role="status">{t('Loading map…')}</p>}>
        <MapView
          slug={project.slug} initialBounds={initialBounds} layers={project.layers} opacities={opacities} map={map} enabled={enabled} hidden={hidden} unlabeled={unlabeled} mode={mode} basemap={basemap}
          buildings={buildings}
          selected={picked ? picked.features[picked.index] : null} selectionColor={project.selectionColor} onPick={onPick}
          ruler={ruler} onRulerPoint={addPoint}
          comments={commentMarks} onPlace={draft?.step === 'place' ? placeComment : null} onStroke={draft?.step === 'sketch' ? sketchStroke : null} onPickComment={onPickComment}
          onLayerReport={onLayerReport} onBasemapError={setBasemapError} onMapError={setMapError}
        />
      </Suspense>
      <div className="map-controls">
        <div className="glass control-group" role="group" aria-label={t('Map view')}>
          {(['2D', '3D'] as const).map((value) => (
            <button key={value} type="button" aria-pressed={mode === value}
              title={value === '3D' ? t('Tilt and turn with the right button, Ctrl + drag or two fingers') : undefined} onClick={() => setMode(value)}>{value}</button>
          ))}
        </div>
        <BasemapControls basemap={basemap} onChange={setBasemap} />
        <div className="glass control-group" role="group" aria-label={t('Zoom and position')}>
          <button type="button" className="icon" aria-label={t('Zoom in')} title={t('Zoom in')} onClick={() => map.current?.zoom('in')}>
            <Plus aria-hidden size={16} />
          </button>
          <button type="button" className="icon" aria-label={t('Zoom out')} title={t('Zoom out')} onClick={() => map.current?.zoom('out')}>
            <Minus aria-hidden size={16} />
          </button>
          <button type="button" className="icon" aria-label={t('Initial view')} title={t('Initial view')} onClick={() => map.current?.show(project.bounds)}>
            <RotateCcw aria-hidden size={16} />
          </button>
          <button type="button" className="icon" aria-label={t('Measure distance')} title={t('Measure distance')} aria-pressed={ruler !== null}
            onClick={() => { setRuler(ruler ? null : []); if (placing) cancelComment(); closeFeature() }}>
            <Ruler aria-hidden size={16} />
          </button>
          {mode === '3D' && ionToken && (
            <button type="button" className="icon" aria-label={t('3D buildings')} title={t('3D buildings')} aria-pressed={buildings}
              onClick={() => setBuildings(!buildings)}>
              <Building2 aria-hidden size={16} />
            </button>
          )}
          {mode === '3D' && (
            <button type="button" className="icon" aria-label={t('View from above')} title={t('View from above')} onClick={() => map.current?.topView()}>
              <ArrowDownToDot aria-hidden size={16} />
            </button>
          )}
        </div>
        {noticeText && (
          <div className="glass control-group">
            <button type="button" className="icon" aria-label={t('Read the notice')} title={t('Read the notice')} onClick={() => setNoticeOpen(true)}>
              <Info aria-hidden size={16} />
            </button>
          </div>
        )}
        {canComment && (
          <div className="glass control-group">
            <button type="button" className="icon" aria-label={t('Comments')} title={t('Comments')} aria-expanded={panel === 'comments' && !(docked || (narrow && placing))}
              onClick={() => { if (placing) cancelComment(); closeFeature(); setPanel(panel === 'comments' && !(docked || (narrow && placing)) ? null : 'comments') }}>
              <MessageSquare aria-hidden size={16} />
            </button>
          </div>
        )}
      </div>
      {panel === 'project' && user && project.access === 'edit' && (
        <ProjectPanel
          project={project} user={user} map={map} setSaveState={setSaveState} onClose={() => setPanel(null)} onSaved={onSaved} onDeleted={onDeleted}
        />
      )}
      {layersOpen && (
        <LayersPanel
          project={project} editing={canEdit ? { map, onSaved, imports, onOpacity: tryOpacity } : undefined}
          enabled={enabled} reports={reports} showMetrics={user?.role === 'admin'}
          find={find} onFound={(feature) => { setPicked({ features: [feature], index: 0 }); goTo(feature) }}
          folded={folded} onFold={setFolded} onToggle={toggle} hidden={hidden} onToggleValue={toggleValue} unlabeled={unlabeled} onLabels={showLabels} table={tableLayer?.id ?? null} onTable={openTable} side={side} onSide={onSide} onClose={() => setLayersOpen(false)}
          removed={removed} onRemove={remove} saving={saving}
        />
      )}
      {/* On narrow screens the panel covers the map, so it leaves while the place is chosen. */}
      {panel === 'comments' && canComment && !(narrow && placing) && (
        <CommentsPanel
          slug={project.slug} userId={user.id} canDeleteAll={project.access === 'edit'} comments={comments} error={commentsError} onReload={loadComments}
          authors={authors} hidden={hiddenAuthors} onShowAuthor={showAuthor}
          draft={draft} onDraft={setDraft} onStart={(next) => { setRuler(null); closeFeature(); showAuthor(user.id, true); setDraft(next) }}
          chosen={chosenComment} onChoose={({ id, geometry }: Comment) => { setChosenComment(id); map.current?.goTo(boundsOfComment(geometry)) }}
          onClose={() => { if (placing) cancelComment(); setPanel(null) }}
        />
      )}
      {placing && <CommentBar draft={draft} onDraft={setDraft} onCenter={() => { if (map.current) placeComment(map.current.center()) }} onCancel={cancelComment} />}
      {tableLayer && (
        <AttributeTable
          key={tableLayer.id} layer={tableLayer} features={map.current?.propertiesOf(tableLayer.id) ?? []} loading={reports[tableLayer.id]?.state === 'loading'}
          hidden={hidden[tableLayer.id]} selected={picked?.features[picked.index].layerId === tableLayer.id ? picked.features[picked.index].index : undefined}
          onSelect={(feature) => { setPicked({ features: [feature], index: 0, keepFocus: !narrow }); goTo(feature) }} onClose={closeTable}
        />
      )}
      {picked && (
        <div className={popup ? 'popup-area' : undefined}>
          <FeaturePanel
            picked={picked} layers={project.layers} map={map} popup={popup} onPopup={onPopup} onGo={goTo} onClose={closeFeature}
            onSelect={(index) => setPicked({ ...picked, index })}
          />
        </div>
      )}
      {noticeOpen && noticeText && (
        <NoticeDialog project={project.name} notice={noticeText} onClose={() => {
          markRead(user?.id, project.slug, noticeText)
          setNoticeOpen(false)
        }} />
      )}
      {ruler && (
        <RulerBar points={ruler} onUndo={() => setRuler(ruler.slice(0, -1))} onClear={() => setRuler([])} onClose={() => setRuler(null)} />
      )}
      {dropping && <div className="file-drop"><p className="notice">{t('Drop the files to import them into {name}.', { name: project.name })}</p></div>}
      {notice && !ruler && !placing && <p className="notice map-notice" role="status">{notice}</p>}
    </>
  )
}

/** Without `user`, there is no list of projects: only the public one of the link opens. */
function Workspace({ user, onSignIn, onLogout, onOwnChange }: {
  user: SessionUser | null; onSignIn: () => void; onLogout: () => void; onOwnChange: () => void
}) {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [slug, setSlug] = useState(linkedProject)
  const [project, setProject] = useState<ViewerProject | null>(null)
  const narrow = useMediaQuery(narrowScreen)
  const [panel, setPanel] = useState<PanelName>(null)
  // On narrow screens the panel covers the map: it only opens on request.
  const [layersWanted, setLayersWanted] = useState(!narrow)
  const [side, setSide] = useState(savedSide)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [popup, setPopup] = useState(savedPopup)
  const [saveState, setSaveState] = useState<SaveState>('clean')
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const [saveError, setSaveError] = useState('')
  const [error, setError] = useState('')
  const [locked, setLocked] = useState(false)
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const [reload, setReload] = useState(0)
  const map = useRef<MapHandle | null>(null)
  const openSlug = useRef(slug)
  const signedIn = user !== null
  const canCreate = user !== null && isEditorRole(user.role)

  useEffect(() => {
    const abort = new AbortController()
    setCatalogLoaded(false)
    void listProjects(abort.signal).then((entries) => {
      if (abort.signal.aborted) return
      setProjects(entries)
      setCatalogLoaded(true)
      // The project of the link stays even if it is not in the list: public ones are not.
      setSlug((current) => current || entries.find((entry) => entry.slug === 'santa-rosa')?.slug || entries[0]?.slug || '')
    }).catch(() => {
      if (!abort.signal.aborted) setError(t('Projects could not be loaded. Try again in a moment.'))
    })
    return () => abort.abort()
  }, [reload])

  useEffect(() => {
    setProject(null)
    setPicked(null)
    setError('')
    setLocked(false)
    openSlug.current = slug
    setSaveState('clean')
    setRemoved(new Set())
    setSaveError('')
    if (!slug) return
    const abort = new AbortController()
    void getProject(slug, abort.signal).then((entry) => {
      if (!abort.signal.aborted) setProject(entry)
    }).catch((reason) => {
      if (abort.signal.aborted) return
      if (reason instanceof ApiError && reason.needsPassword) setLocked(true)
      else setError(reason instanceof ApiError && [401, 404].includes(reason.status)
        ? signedIn ? t('This project is not available to you.') : t('This map is not public. Sign in if it was shared with you.')
        : t('The project could not be loaded. Try again in a moment.'))
    })
    return () => abort.abort()
  }, [slug, reload, signedIn])

  const loadedSlug = project?.slug
  const nothingToOpen = catalogLoaded && !slug
  useEffect(() => {
    if (loadedSlug || nothingToOpen) rememberProject(loadedSlug ?? '')
  }, [loadedSlug, nothingToOpen])

  const edited = saveState === 'edited' || (saveState !== 'saving' && removed.size > 0)
  useEffect(() => {
    if (!edited) return
    // The browser asks before closing or reloading the page.
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [edited])
  const mayLeave = () => !edited || window.confirm(t('This project has unsaved changes. Leave without saving them?'))

  function remove(id: string, removing: boolean) {
    setSaveError('')
    setRemoved((current) => new Set(removing ? [...current, id] : [...current].filter((other) => other !== id)))
  }

  /** Deletes the layers and then, if they were edited, saves the project settings. */
  async function saveLayers(slug: string) {
    const settings = saveState === 'edited' ? document.querySelector<HTMLFormElement>(`#${settingsForm}`) : null
    if (settings && !settings.reportValidity()) return
    setSaveError('')
    setSaveState('saving')
    const finish = (state: SaveState) => setSaveState((current) => current === 'saving' ? state : current)
    try {
      await deleteLayers(slug, removed, saved)
      if (settings?.isConnected) settings.requestSubmit()
      else finish('saved')
    } catch (error) {
      finish(settings ? 'edited' : 'clean')
      if (openSlug.current === slug) setSaveError(messageOf(error))
    }
  }

  function saved(next: ViewerProject) {
    // The answer may arrive after opening another project.
    if (openSlug.current === next.slug) {
      setProject(next)
      // A new layer may take the id of a deleted one.
      setRemoved((current) => new Set([...current].filter((id) => next.layers.some((layer) => layer.id === id))))
    }
    setProjects((current) => current.map((entry) => entry.slug === next.slug ? { ...entry, name: next.name } : entry))
  }

  function created(next: ViewerProject) {
    setProjects((current) => [...current, next])
    setPanel(null)
    setLayersWanted(true)
    if (mayLeave()) setSlug(next.slug)
  }

  function deleted() {
    const rest = projects.filter((entry) => entry.slug !== slug)
    setProjects(rest)
    setSlug(rest[0]?.slug ?? '')
    setPanel(null)
  }

  function movePicked(next: boolean) {
    setPopup(next)
    savePopup(next)
  }

  function moveLayers(next: Side) {
    setSide(next)
    saveSide(next)
  }

  // The feature goes opposite the layers and takes the place of a panel that was there. On narrow screens, of any panel. It returns when the feature closes.
  const docked = picked !== null && (narrow || !popup)
  const covered = docked && (narrow || panel !== null)
  const open = covered ? null : panel
  // The dashboard needs the room of both.
  const layersOpen = layersWanted && panel !== 'admin'
  const layersShown = layersOpen && !(narrow && (picked || panel))
  function toggle(name: PanelName) {
    if (covered) setPicked(null)
    setPanel(open === name ? null : name)
    if (narrow) setLayersWanted(false)
  }
  function toggleLayers() {
    if (narrow && covered) setPicked(null)
    if (narrow || panel === 'admin') setPanel(null)
    setLayersWanted(!layersShown)
  }
  const tool = (name: PanelName | 'layers', label: string, Icon: LucideIcon, text = label) => (
    <button type="button" className={name === 'admin' ? 'tool admin-shortcut' : 'tool'}
      aria-expanded={name === 'layers' ? layersShown : open === name} aria-label={label} title={label} onClick={() => name === 'layers' ? toggleLayers() : toggle(name)}>
      <Icon aria-hidden size={16} /><span>{text}</span>
    </button>
  )
  const saveLabel = edited ? t('Save') : saveState === 'saving' ? t('One moment…') : saveState === 'saved' ? t('Saved') : t('Save')
  const SaveIcon = !edited && saveState === 'saved' ? Check : Save
  const shown = project?.slug === slug && !error ? project : null
  const empty = nothingToOpen && !error
  const opposite = side === 'left' ? 'right' : 'left'
  const layout = [
    'viewer', `layers-${side}`, layersOpen && !empty && `with-${side}`, (docked || (panel && !(panel === 'comments' && shown?.access === 'view'))) && `with-${opposite}`,
    panel && 'with-panel', open === 'admin' && 'with-admin', docked && 'with-feature',
  ].filter(Boolean).join(' ')

  return (
    <main className={layout}>
      <header className="glass header">
        <h1>FLYGHT7 · {t('Web viewer')}</h1>
        {projects.length > 0 ? (
          <label className="project-select">
            <span>{t('Project')}</span>
            <select value={slug} onChange={(event) => { if (mayLeave()) setSlug(event.currentTarget.value) }}>
              {!projects.some((entry) => entry.slug === slug) && <option value={slug} disabled>{shown?.name ?? t('Choose a project')}</option>}
              {projects.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.name}</option>)}
            </select>
          </label>
        ) : shown && (
          <p className="project-select"><span>{t('Project')}</span> <strong>{shown.name}</strong></p>
        )}
        <div className="header-actions">
          {canCreate && tool('new', t('New'), FolderPlus)}
          {shown?.access === 'edit' && (
            // On narrow screens the feature hides the panel, and with it what the form has to say.
            <button type="submit" form={settingsForm} className={edited ? 'tool save edited' : 'tool save'}
              aria-label={saveLabel} title={t('Save project')} disabled={!edited}
              onClick={(event) => {
                if (covered) flushSync(() => setPicked(null))
                if (removed.size === 0) return
                event.preventDefault()
                void saveLayers(shown.slug)
              }}>
              <SaveIcon aria-hidden size={16} /><span>{saveLabel}</span>
            </button>
          )}
          {user && tool('account', t('Account: {name}', { name: user.name }), CircleUser, user.name)}
          {user?.role === 'admin' && tool('admin', t('Admin'), Shield)}
          {shown?.access === 'edit' && tool('project', t('Project'), SlidersHorizontal)}
          {shown && tool('layers', t('Layers'), Layers)}
          {!user && (
            <button type="button" className="tool" aria-label={t('Sign in')} title={t('Sign in')} onClick={onSignIn}>
              <LogIn aria-hidden size={16} /><span>{t('Sign in')}</span>
            </button>
          )}
          <LanguageButton />
        </div>
        <p className="announcement" role="status">{!edited && saveState === 'saved' ? t('Project saved.') : ''}</p>
        {saveError && <p className="notice save-error error" role="alert">{saveError}</p>}
      </header>
      {error ? (
        <div className="notice status-center" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setReload((current) => current + 1)}>{t('Refresh')}</button>
        </div>
      ) : locked ? (
        <MapPassword key={slug} slug={slug} onUnlocked={() => setReload((current) => current + 1)} onSignIn={signedIn ? undefined : onSignIn} />
      ) : shown ? (
        <ProjectMap
          key={shown.slug} project={shown} user={user} panel={panel} setPanel={setPanel} layersOpen={layersOpen} layersShown={layersShown} setLayersOpen={setLayersWanted} side={side} onSide={moveLayers} map={map}
          picked={picked} setPicked={setPicked} popup={popup} onPopup={movePicked} removed={removed} onRemove={remove} saving={saveState === 'saving'} setSaveState={setSaveState} onSaved={saved} onDeleted={deleted}
        />
      ) : empty ? (
        <ProjectMap
          key="" project={emptyMap} user={user} panel={null} setPanel={setPanel} layersOpen={false} layersShown={false} setLayersOpen={setLayersWanted} side={side} onSide={moveLayers} map={map}
          picked={picked} setPicked={setPicked} popup={popup} onPopup={movePicked} removed={removed} onRemove={remove} saving={saveState === 'saving'} setSaveState={setSaveState} onSaved={saved} onDeleted={deleted}
          hint={!user ? t('Open the link of a map, or sign in to see yours.')
            : canCreate ? t('You have no projects yet. Create the first one with New.') : t('No projects have been shared with you yet.')}
        />
      ) : (
        <p className="notice status-center" role="status">{t('Loading project…')}</p>
      )}
      {panel === 'new' && canCreate && (
        <NewProjectPanel currentView={() => map.current?.readView() ?? null} onClose={() => setPanel(null)} onCreated={created} />
      )}
      {panel === 'account' && user && (
        <AccountPanel user={user} onClose={() => setPanel(null)} onLogout={onLogout} onOpenAdmin={() => setPanel('admin')} onOwnChange={onOwnChange} />
      )}
      {panel === 'admin' && user?.role === 'admin' && (
        <AdminPanel user={user} onClose={() => setPanel(null)} onOwnChange={onOwnChange} />
      )}
    </main>
  )
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [check, setCheck] = useState(0)
  const [signingIn, setSigningIn] = useState(false)
  // Changing the language redraws everything without reloading the map.
  useSyncExternalStore(subscribe, getLanguage)
  const hasSession = useRef(false)
  useEffect(() => { hasSession.current = Boolean(user) }, [user])

  useEffect(() => {
    watchSession(() => {
      // People who are just viewing are not asked for an account: this is for a session that expired.
      if (!hasSession.current) return
      setUser(null)
      setSigningIn(true)
    })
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
          <p>{t('The viewer API cannot be reached.')}</p>
          <button type="button" onClick={recheck}>{t('Try again')}</button>
        </div>
      </main>
    )
  }
  if (user === undefined) return <main className="login"><p className="notice" role="status">{t('Loading…')}</p></main>
  if (!user && signingIn) {
    return <Login onBack={() => setSigningIn(false)} onLogin={(next) => { forgetNotices(); setSigningIn(false); setUser(next) }} />
  }
  if (user?.pending) {
    return (
      <FinishLogin key={user.pending} user={user} step={user.pending} onVerified={setUser} onDone={recheck} onLogout={() => setUser(null)} />
    )
  }
  // The key discards everything loaded when the account or role changes.
  return (
    <Workspace key={user ? `${user.id}:${user.role}` : 'public'} user={user}
      onSignIn={() => setSigningIn(true)} onLogout={() => { rememberProject(''); setUser(null) }} onOwnChange={recheck} />
  )
}
