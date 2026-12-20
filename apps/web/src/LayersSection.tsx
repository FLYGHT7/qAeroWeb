import { useState } from 'react'
import type { RefObject } from 'react'
import { layerIcons } from '../../../shared/viewer.ts'
import type { ImportedLayer, ImportResult, LayerIcon, LayerSummary, Outline, ViewerProject } from '../../../shared/viewer.ts'
import { ApiError, deleteLayer, importFile, orderLayers, updateLayer } from './api.ts'
import { ColorFields } from './ColorFields.tsx'
import { ActionForm, Field, messageOf } from './forms.tsx'
import { iconChoices } from './icons.tsx'
import { Swatch } from './LayersPanel.tsx'
import type { MapHandle } from './map-types.ts'
import { featureCount, formatNumber, t } from './language.ts'

const maximumBytes = 25 * 1024 * 1024

function summary({ features, repaired, skipped }: ImportedLayer): string {
  return [
    featureCount(features),
    repaired && t('{count} with repaired geometry', { count: formatNumber(repaired) }),
    skipped && t('{count} without valid geometry, not imported', { count: formatNumber(skipped) }),
  ].filter(Boolean).join(' · ')
}

function ImportForm({ project, map, onImported }: {
  project: ViewerProject; map: RefObject<MapHandle | null>; onImported: (result: ImportResult) => void
}) {
  const [needsEpsg, setNeedsEpsg] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)

  return (
    <>
      <ActionForm label={t('Import file')} submit={t('Import file')} resetOnSuccess action={async (data) => {
        setResult(null)
        const file = data.get('file') as File
        if (file.size > maximumBytes) throw new ApiError(413, t('The file is larger than 25 MB. Simplify or split the layer.'))
        try {
          const next = await importFile(project.slug, file, String(data.get('epsg') ?? '').trim())
          setNeedsEpsg(false)
          setResult(next)
          onImported(next)
          return next.layers.length === 1 ? t('1 layer created.') : t('{count} layers created.', { count: next.layers.length })
        } catch (error) {
          if (error instanceof ApiError && error.needsEpsg) setNeedsEpsg(true)
          throw error
        }
      }}>
        <Field label={t('File')} name="file" type="file" accept=".kml,.kmz,.zip,.geojson,.json"
          hint={t('KML, KMZ, GeoJSON or zipped Shapefile, up to 25 MB.')}
          onChange={() => { setNeedsEpsg(false); setResult(null) }} />
        {needsEpsg && (
          <Field label={t('EPSG code of the file')} name="epsg" inputMode="numeric" pattern="\s*\d{4,6}\s*" autoComplete="off" autoFocus
            hint={t('Only the number. For example, 32616 for UTM zone 16N.')} />
        )}
      </ActionForm>
      {result && (
        <div className="import-result">
          <ul className="entries">
            {result.layers.filter(({ id }) => project.layers.some((layer) => layer.id === id)).map((layer) => (
              <li key={layer.id} className="member">
                <span>{layer.name}<small>{summary(layer)}</small></span>
                <button type="button" aria-label={t('Go to layer {name}', { name: layer.name })} onClick={() => map.current?.goTo(layer.bounds)}>{t('Go to layer')}</button>
              </li>
            ))}
          </ul>
          <small>{t('Source coordinate system: {name}', { name: result.crs })}</small>
          {result.warnings.map((warning) => <small key={warning}>{warning}</small>)}
        </div>
      )}
    </>
  )
}

function LayerEditor({ slug, layer, onSaved }: {
  slug: string; layer: LayerSummary; onSaved: (project: ViewerProject) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [choice, setChoice] = useState(layer.style.by)
  const [opacity, setOpacity] = useState(Math.round(layer.style.fillOpacity * 100))

  return (
    <div className="layer-editor">
      <ActionForm label={t('Edit {name}', { name: layer.name })} submit={t('Save layer')} action={async (data) => {
        if (choice && !choice.field) throw new ApiError(422, t('Choose an attribute or go back to One color.'))
        onSaved(await updateLayer(slug, layer.id, {
          name: String(data.get('name')),
          visible: data.has('visible'),
          style: {
            color: String(data.get('color')), fillOpacity: opacity / 100, by: choice,
            outline: data.get('outline') as Outline, icon: (data.get('icon') || undefined) as LayerIcon | undefined,
          },
        }))
        return t('Layer saved.')
      }}>
        <Field label={t('Name')} name="name" maxLength={120} autoComplete="off" defaultValue={layer.name} />
        <ColorFields slug={slug} layer={layer} choice={choice} onChange={setChoice} />
        <Field label={choice ? t('Color for the rest') : t('Layer color')} name="color" type="color" defaultValue={layer.style.color} />
        <Field label={t('Fill opacity: {value}%', { value: opacity })} type="range" min={0} max={100} step={1}
          value={opacity} onChange={(event) => setOpacity(event.currentTarget.valueAsNumber)} />
        <label className="field">{t('Outline')}
          <select name="outline" defaultValue={layer.style.outline}>
            <option value="none">{t('No outline')}</option>
            <option value="solid">{t('Solid')}</option>
            <option value="dashed">{t('Dashed')}</option>
          </select>
          <small>{t('Lines are always drawn. Dashed changes them too.')}</small>
        </label>
        <label className="field">{t('Marker icon')}
          <select name="icon" defaultValue={layer.style.icon ?? ''}>
            <option value="">{t('No icon')}</option>
            {layerIcons.map((icon) => <option key={icon} value={icon}>{t(iconChoices[icon].label)}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" name="visible" defaultChecked={layer.visible} />{t('Visible when the project opens')}</label>
      </ActionForm>
      {confirming ? (
        <ActionForm label={t('Delete {name}', { name: layer.name })} submit={t('Delete permanently')} action={async () => {
          onSaved(await deleteLayer(slug, layer.id))
        }}>
          <p>{t('The layer and its data will be deleted for every account. This cannot be undone.')}</p>
          <button type="button" autoFocus onClick={() => setConfirming(false)}>{t('Cancel')}</button>
        </ActionForm>
      ) : <button type="button" onClick={() => setConfirming(true)}>{t('Delete layer')}</button>}
    </div>
  )
}

export function LayersSection({ project, map, onSaved, onImported }: {
  project: ViewerProject; map: RefObject<MapHandle | null>
  onSaved: (project: ViewerProject) => void; onImported: (result: ImportResult) => void
}) {
  const [order, setOrder] = useState<{ busy: boolean; error: boolean; text: string }>({ busy: false, error: false, text: '' })
  const { slug, layers } = project

  async function move(index: number, step: -1 | 1) {
    if (order.busy) return
    const ids = layers.map(({ id }) => id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + step, 0, id)
    setOrder({ busy: true, error: false, text: '' })
    try {
      onSaved(await orderLayers(slug, ids))
      setOrder({ busy: false, error: false, text: t('{name}: position {position} of {total}.', { name: layers[index].name, position: index + step + 1, total: layers.length }) })
    } catch (error) {
      setOrder({ busy: false, error: true, text: messageOf(error) })
    }
  }

  return (
    <section>
      <h3>{t('Layers')}</h3>
      <ImportForm project={project} map={map} onImported={onImported} />
      {layers.length === 0 && <p>{t('This project has no layers yet.')}</p>}
      {layers.length > 1 && <small>{t('The first layer in the list is drawn on top of the others.')}</small>}
      <ul className="entries">
        {layers.map((layer, index) => (
          <li key={layer.id} className="layer-row">
            <details>
              <summary>
                <Swatch style={layer.style} />
                <span>{layer.name}</span>
              </summary>
              <LayerEditor slug={slug} layer={layer} onSaved={(next) => {
                setOrder({ busy: false, error: false, text: '' })
                onSaved(next)
              }} />
            </details>
            {/* aria-disabled conserva el foco del teclado al llegar a un extremo. */}
            <button type="button" aria-label={t('Move {name} up', { name: layer.name })} aria-disabled={index === 0}
              onClick={() => index > 0 && void move(index, -1)}>↑</button>
            <button type="button" aria-label={t('Move {name} down', { name: layer.name })} aria-disabled={index === layers.length - 1}
              onClick={() => index < layers.length - 1 && void move(index, 1)}>↓</button>
          </li>
        ))}
      </ul>
      <p className={order.error ? 'result error' : 'result'} role="status">{order.text}</p>
    </section>
  )
}
