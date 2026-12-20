import { useEffect, useState } from 'react'
import type { RefObject } from 'react'
import type { Access, Bounds, ImportResult, ProjectMember, SessionUser, ViewerProject } from '../../../shared/viewer.ts'
import { DeleteProject } from './DeleteProject.tsx'
import { LayersSection } from './LayersSection.tsx'
import type { MapHandle } from './map-types.ts'
import { addMember, createProject, listMembers, removeMember, updateProject } from './api.ts'
import { ActionForm, EmailField, Field, messageOf, Panel } from './forms.tsx'

const honduras: Bounds = [-89.45, 12.95, -82.8, 17.3]
const degrees = new Intl.NumberFormat('es', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

export function NewProjectPanel({ currentView, onClose, onCreated }: {
  currentView: () => Bounds | null; onClose: () => void; onCreated: (project: ViewerProject) => void
}) {
  return (
    <Panel id="new-project" title="Nuevo proyecto" onClose={onClose}>
      <ActionForm label="Nuevo proyecto" submit="Crear proyecto" action={async (data) => {
        onCreated(await createProject(String(data.get('name')), currentView() ?? honduras))
      }}>
        <Field label="Nombre" name="name" maxLength={120} autoComplete="off" autoFocus
          hint="Se abrirá con la vista actual del mapa. Puedes cambiarla después." />
      </ActionForm>
    </Panel>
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
      <h3>Acceso</h3>
      {members?.length === 0 && <p>Todavía no lo has compartido.</p>}
      <ul className="entries">
        {members?.map((member) => (
          <li key={member.id} className="member">
            <span>{member.name}<small>{member.email} · {member.access === 'edit' ? 'Edita' : 'Consulta'}</small></span>
            {(isAdmin || member.access === 'view') && (
              <button type="button" aria-label={`Retirar acceso a ${member.name}`} onClick={() => void remove(member)}>Retirar</button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <ActionForm label="Compartir proyecto" submit="Compartir" resetOnSuccess action={async (data) => {
        const member = await addMember(slug, String(data.get('email')), (data.get('access') ?? 'view') as Access)
        setMembers((current) => [...(current ?? []).filter(({ id }) => id !== member.id), member])
        return `${member.name} ya tiene acceso.`
      }}>
        <EmailField label="Correo de la cuenta" autoComplete="off" hint={isAdmin ? undefined : 'Podrá ver el proyecto, pero no editarlo.'} />
        {isAdmin && (
          <label className="field">Acceso
            <select name="access" defaultValue="view">
              <option value="view">Consultar</option>
              <option value="edit">Editar (cuenta WebEditor)</option>
            </select>
          </label>
        )}
      </ActionForm>
    </section>
  )
}

export function ProjectPanel({ project, user, map, onClose, onSaved, onImported, onDeleted }: {
  project: ViewerProject; user: SessionUser; map: RefObject<MapHandle | null>
  onClose: () => void; onSaved: (project: ViewerProject) => void; onImported: (result: ImportResult) => void
  onDeleted: () => void
}) {
  const [bounds, setBounds] = useState(project.bounds)
  const [viewNote, setViewNote] = useState('')
  const [west, south, east, north] = bounds.map((value) => degrees.format(value))

  return (
    <Panel id="project" title="Proyecto" onClose={onClose}>
      <ActionForm label="Configurar proyecto" submit="Guardar proyecto" action={async (data) => {
        onSaved(await updateProject(project.slug, {
          name: String(data.get('name')),
          bounds,
          notice: String(data.get('notice')),
        }))
        setViewNote('')
        return 'Proyecto guardado.'
      }}>
        <Field label="Nombre" name="name" maxLength={120} autoComplete="off" defaultValue={project.name} />
        <fieldset>
          <legend>Encuadre inicial</legend>
          <p>Longitud {west} a {east}<br />Latitud {south} a {north}</p>
          <button type="button" onClick={() => {
            const view = map.current?.readView() ?? null
            if (view) setBounds(view)
            setViewNote(view ? 'Vista tomada. Guarda el proyecto para aplicarla.' : 'Acerca el mapa para poder tomar la vista.')
          }}>Usar vista actual</button>
          <small role="status">{viewNote}</small>
        </fieldset>
        <label className="field">Aviso al abrir
          <textarea name="notice" rows={4} maxLength={2000} defaultValue={project.notice} />
          <small>Cada persona lo ve una vez por sesión y puede releerlo en el mapa. Déjalo vacío si no hace falta.</small>
        </label>
      </ActionForm>
      <LayersSection project={project} map={map} onSaved={onSaved} onImported={onImported} />
      <Members slug={project.slug} isAdmin={user.role === 'admin'} />
      {project.canManage && <DeleteProject project={project} onDeleted={onDeleted} />}
    </Panel>
  )
}
