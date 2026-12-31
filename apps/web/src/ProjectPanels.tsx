import { useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import { basemaps } from '../../../shared/viewer.ts'
import type { Access, BasemapName, Bounds, ProjectMember, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { basemapLabels } from './BasemapControls.tsx'
import { DeleteProject } from './DeleteProject.tsx'
import { IconsSection } from './IconsSection.tsx'
import type { MapHandle } from './map-types.ts'
import { addMember, createProject, listMembers, removeMember, updateProject } from './api.ts'
import { RecycleBin } from './RecycleBin.tsx'
import { ActionForm, EmailField, Field, messageOf, Panel } from './forms.tsx'
import { formatNumber, t } from './language.ts'
import { projectLink } from './project-link.ts'
import { minimumMapPassword } from '../../../shared/viewer.ts'

/** The state of the project settings. The button that saves them is in the toolbar. */
export type SaveState = 'clean' | 'edited' | 'saving' | 'saved'
export const settingsForm = 'project-settings'

export const honduras: Bounds = [-89.45, 12.95, -82.8, 17.3]

export function NewProjectPanel({ currentView, onClose, onCreated }: {
  currentView: () => Bounds | null; onClose: () => void; onCreated: (project: ViewerProject) => void
}) {
  return (
    <Panel id="new-project" title={t('New project')} onClose={onClose}>
      <ActionForm label={t('New project')} submit={t('Create project')} action={async (data) => {
        onCreated(await createProject(String(data.get('name')), currentView() ?? honduras))
      }}>
        <Field label={t('Name')} name="name" maxLength={120} autoComplete="off" autoFocus
          hint={t('It will open with the current map view. You can change it later.')} />
      </ActionForm>
      <RecycleBin onRestored={onCreated} />
    </Panel>
  )
}

function ProjectLink({ project }: { project: ViewerProject }) {
  const [note, setNote] = useState('')
  const input = useRef<HTMLInputElement>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(projectLink(project.slug))
      setNote(t('Link copied.'))
    } catch {
      input.current?.select()
      setNote(t('Copy the selected link.'))
    }
  }

  return (
    <section>
      <h3>{t('Link')}</h3>
      <label className="field">{t('Address of this project')}
        <input ref={input} readOnly value={projectLink(project.slug)} onFocus={(event) => event.currentTarget.select()} />
        <small>{project.public
          ? t('Anyone with the link can open it, without an account.')
          : project.hasPassword ? t('Anyone with the link and the password can open it, without an account.')
            : t('Only accounts with access can open it. To share it with people who have no account, give it a password or make it public.')}</small>
      </label>
      <button type="button" onClick={() => void copy()}>{t('Copy link')}</button>
      <small role="status">{note}</small>
    </section>
  )
}

function Members({ slug, isAdmin }: { slug: string; isAdmin: boolean }) {
  const [members, setMembers] = useState<ProjectMember[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const abort = new AbortController()
    void listMembers(slug, abort.signal).then(setMembers).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [slug])

  async function remove(member: ProjectMember) {
    setError('')
    try {
      await removeMember(slug, member.id)
      setMembers((current) => current!.filter(({ id }) => id !== member.id))
    } catch (reason) {
      setError(messageOf(reason))
    }
  }

  return (
    <section>
      <h3>{t('Access')}</h3>
      {members?.length === 0 && <p>{t('You have not shared it yet.')}</p>}
      <ul className="entries">
        {members?.map((member) => (
          <li key={member.id} className="member">
            <span>{member.name}<small>{member.email} · {member.access === 'edit' ? t('Can edit') : t('Can view')}</small></span>
            {(isAdmin || member.access === 'view') && (
              <button type="button" aria-label={t('Remove access for {name}', { name: member.name })} onClick={() => void remove(member)}>{t('Remove')}</button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <ActionForm label={t('Share project')} submit={t('Share')} resetOnSuccess action={async (data) => {
        const member = await addMember(slug, String(data.get('email')), (data.get('access') ?? 'view') as Access)
        setMembers((current) => [...(current ?? []).filter(({ id }) => id !== member.id), member])
        return t('{name} now has access.', { name: member.name })
      }}>
        <EmailField label={t('Account email')} autoComplete="off" hint={isAdmin ? undefined : t('They will be able to view the project, but not edit it.')} />
        {isAdmin && (
          <label className="field">{t('Access')}
            <select name="access" defaultValue="view">
              <option value="view">{t('View')}</option>
              <option value="edit">{t('Edit (WebEditor account)')}</option>
            </select>
          </label>
        )}
      </ActionForm>
    </section>
  )
}

export function ProjectPanel({ project, user, map, setSaveState, onClose, onSaved, onDeleted }: {
  project: ViewerProject; user: SessionUser; map: RefObject<MapHandle | null>
  setSaveState: Dispatch<SetStateAction<SaveState>>
  onClose: () => void; onSaved: (project: ViewerProject) => void; onDeleted: () => void
}) {
  const [link, setLink] = useState<'accounts' | 'password' | 'public'>(project.public ? 'public' : project.hasPassword ? 'password' : 'accounts')
  const [password, setPassword] = useState('')
  const [bounds, setBounds] = useState(project.bounds)
  const [viewNote, setViewNote] = useState('')
  const [basemap, setBasemap] = useState(project.basemap)
  const [west, south, east, north] = bounds.map((value) => formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 }))

  // Closing the panel discards what was not saved.
  useEffect(() => () => setSaveState('clean'), [setSaveState])

  return (
    <Panel id="project" title={t('Project')} onClose={onClose}>
      <ActionForm id={settingsForm} label={t('Project settings')} onEdit={() => setSaveState('edited')} action={async (data) => {
        setSaveState('saving')
        // What is edited while saving is still to be saved.
        const finish = (state: SaveState) => setSaveState((current) => current === 'saving' ? state : current)
        try {
          onSaved(await updateProject(project.slug, {
            name: String(data.get('name')),
            bounds,
            notice: String(data.get('notice')),
            selectionColor: String(data.get('selectionColor')),
            noticeShown: data.has('noticeShown'),
            basemap,
            ...(basemap === 'none' && { background: String(data.get('background')) }),
            ...(project.canManage && {
              public: link === 'public',
              // An empty one keeps the current password.
              ...(link !== 'password' ? { password: null } : password && { password }),
            }),
          }))
          // One that was written while saving is still to be saved.
          setPassword((current) => current === password ? '' : current)
          setViewNote('')
          finish('saved')
        } catch (error) {
          finish('edited')
          throw error
        }
      }}>
        <Field label={t('Name')} name="name" maxLength={120} autoComplete="off" defaultValue={project.name} />
        <fieldset>
          <legend>{t('Initial view')}</legend>
          <p>{t('Longitude {west} to {east}', { west, east })}<br />{t('Latitude {south} to {north}', { south, north })}</p>
          <button type="button" onClick={() => {
            const view = map.current?.readView() ?? null
            if (view) {
              setBounds(view)
              setSaveState('edited')
            }
            setViewNote(view ? t('View captured. Save the project to apply it.') : t('Zoom in to capture the view.'))
          }}>{t('Use current view')}</button>
          <small role="status">{viewNote}</small>
        </fieldset>
        <label className="field">{t('Initial basemap')}
          <select value={basemap} onChange={(event) => setBasemap(event.currentTarget.value as BasemapName)}>
            {basemaps.map((name) => <option key={name} value={name}>{t(basemapLabels[name])}</option>)}
          </select>
          <small>{t('The project opens with it. Each person can choose another one on the map.')}</small>
        </label>
        {basemap === 'none' && <Field label={t('Background color')} name="background" type="color" defaultValue={project.background} />}
        <label className="field">{t('Notice on opening')}
          <textarea name="notice" rows={4} maxLength={2000} defaultValue={project.notice} />
          <small>{t('Each person sees it once per session and can read it again from the map. Leave it empty if you do not need one.')}</small>
        </label>
        <div>
          <label className="check">
            <input type="checkbox" name="noticeShown" defaultChecked={project.noticeShown} aria-describedby="notice-hint" />
            {t('Show the notice')}
          </label>
          <small id="notice-hint">{t('Uncheck it to hide the notice and keep its text.')}</small>
        </div>
        <Field label={t('Selection color')} name="selectionColor" type="color" defaultValue={project.selectionColor}
          hint={t('Color of the chosen feature on the map.')} />
        {project.canManage && (
          <fieldset>
            <legend>{t('Who can open the link')}</legend>
            {([['accounts', t('Only accounts with access')], ['password', t('Anyone with the password')], ['public', t('Public: anyone, without an account')]] as const).map(([value, label]) => (
              <label key={value} className="check">
                <input type="radio" name="link" value={value} checked={link === value} onChange={() => setLink(value)} /> {label}
              </label>
            ))}
            {link === 'password' && (
              // It is meant to be sent to others, so it is shown while it is written.
              <Field label={project.hasPassword ? t('New project password') : t('Project password')} name="map-password" autoComplete="off" autoCapitalize="none" spellCheck={false}
                minLength={minimumMapPassword} maxLength={128} required={!project.hasPassword} value={password} onChange={(event) => setPassword(event.currentTarget.value)}
                hint={project.hasPassword ? t('Leave it empty to keep the current one. A new one closes the map to everyone who used the old one.')
                  : t('At least {minimum} characters. Copy it before saving: it is not shown again.', { minimum: minimumMapPassword })} />
            )}
            {link !== 'accounts' && <small>{t('They will see every layer and attribute in this project.')}</small>}
          </fieldset>
        )}
      </ActionForm>
      <IconsSection project={project} onSaved={onSaved} />
      <ProjectLink project={project} />
      <Members slug={project.slug} isAdmin={user.role === 'admin'} />
      {project.canManage && <DeleteProject project={project} onDeleted={onDeleted} />}
    </Panel>
  )
}
