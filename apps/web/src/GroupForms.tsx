import { useState } from 'react'
import type { LayerGroup, LayerSummary, ViewerProject } from '../../../shared/viewer.ts'
import { orderLayers, renameGroup } from './api.ts'
import { ActionForm, Field } from './forms.tsx'
import { regrouped } from './layer-groups.ts'
import { t } from './language.ts'

/** Puts the chosen layers in a new group, in another one or in none. */
export function GroupLayers({ slug, layers, groups, chosen, onSaved }: {
  slug: string; layers: readonly LayerSummary[]; groups: readonly LayerGroup[]; chosen: ReadonlySet<string>; onSaved: (project: ViewerProject) => void
}) {
  const [to, setTo] = useState('new')
  return (
    <ActionForm label={t('Group layers')} submit={t('Save group')} action={async (data) => {
      if (chosen.size === 0) return
      const ids = regrouped(layers, groups, chosen, to || null).map(({ id }) => id)
      onSaved(await orderLayers(slug, ids, { layers: [...chosen], ...(to === 'new' ? { name: String(data.get('group-name')) } : { to: to || null }) }))
    }}>
      {groups.length > 0 && (
        <label className="field">{t('Group')}
          <select value={to} onChange={(event) => setTo(event.currentTarget.value)}>
            <option value="new">{t('New group')}</option>
            {groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            <option value="">{t('No group')}</option>
          </select>
        </label>
      )}
      {to === 'new' && <Field label={t('Group name')} name="group-name" maxLength={120} autoComplete="off" />}
      <small role="status">{chosen.size === 0 ? t('Choose at least one layer.') : chosen.size === 1 ? t('1 layer chosen.') : t('{count} layers chosen.', { count: chosen.size })}</small>
    </ActionForm>
  )
}

export function GroupEditor({ slug, group: { id, name }, onSaved, onUngroup }: {
  slug: string; group: LayerGroup; onSaved: (project: ViewerProject) => void; onUngroup: () => void
}) {
  return (
    <div className="layer-editor">
      <ActionForm label={t('Edit group {name}', { name })} submit={t('Save group')} action={async (data) => {
        onSaved(await renameGroup(slug, id, String(data.get('name'))))
        return t('Group saved.')
      }}>
        <Field label={t('Group name')} name="name" maxLength={120} autoComplete="off" defaultValue={name} />
      </ActionForm>
      <button type="button" onClick={onUngroup}>{t('Ungroup')}</button>
      <small>{t('Its layers stay in the project.')}</small>
    </div>
  )
}
