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

const maximumBytes = 25 * 1024 * 1024
const integer = new Intl.NumberFormat('es')

function summary({ features, repaired, skipped }: ImportedLayer): string {
  return [
    `${integer.format(features)} ${features === 1 ? 'elemento' : 'elementos'}`,
    repaired && `${integer.format(repaired)} con la geometría reparada`,
    skipped && `${integer.format(skipped)} sin geometría válida, no importados`,
  ].filter(Boolean).join(' · ')
}

function ImportForm({ project, map, onImported }: {
  project: ViewerProject; map: RefObject<MapHandle | null>; onImported: (result: ImportResult) => void
}) {
  const [needsEpsg, setNeedsEpsg] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)

  return (
    <>
      <ActionForm label="Importar archivo" submit="Importar archivo" resetOnSuccess action={async (data) => {
        setResult(null)
        const file = data.get('file') as File
        if (file.size > maximumBytes) throw new ApiError(413, 'El archivo supera 25 MB. Simplifica o divide la capa.')
        try {
          const next = await importFile(project.slug, file, String(data.get('epsg') ?? '').trim())
          setNeedsEpsg(false)
          setResult(next)
          onImported(next)
          return next.layers.length === 1 ? 'Se creó 1 capa.' : `Se crearon ${next.layers.length} capas.`
        } catch (error) {
          if (error instanceof ApiError && error.needsEpsg) setNeedsEpsg(true)
          throw error
        }
      }}>
        <Field label="Archivo" name="file" type="file" accept=".kml,.kmz,.zip,.geojson,.json"
          hint="KML, KMZ, GeoJSON o Shapefile en ZIP, hasta 25 MB."
          onChange={() => { setNeedsEpsg(false); setResult(null) }} />
        {needsEpsg && (
          <Field label="Código EPSG del archivo" name="epsg" inputMode="numeric" pattern="\s*\d{4,6}\s*" autoComplete="off" autoFocus
            hint="Solo el número. Por ejemplo, 32616 para UTM zona 16N." />
        )}
      </ActionForm>
      {result && (
        <div className="import-result">
          <ul className="entries">
            {result.layers.filter(({ id }) => project.layers.some((layer) => layer.id === id)).map((layer) => (
              <li key={layer.id} className="member">
                <span>{layer.name}<small>{summary(layer)}</small></span>
                <button type="button" aria-label={`Ir a la capa ${layer.name}`} onClick={() => map.current?.goTo(layer.bounds)}>Ir a la capa</button>
              </li>
            ))}
          </ul>
          <small>Sistema de coordenadas de origen: {result.crs}</small>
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
      <ActionForm label={`Editar ${layer.name}`} submit="Guardar capa" action={async (data) => {
        if (choice && !choice.field) throw new ApiError(422, 'Elige un atributo o vuelve a Un color.')
        onSaved(await updateLayer(slug, layer.id, {
          name: String(data.get('name')),
          visible: data.has('visible'),
          style: {
            color: String(data.get('color')), fillOpacity: opacity / 100, by: choice,
            outline: data.get('outline') as Outline, icon: (data.get('icon') || undefined) as LayerIcon | undefined,
          },
        }))
        return 'Capa guardada.'
      }}>
        <Field label="Nombre" name="name" maxLength={120} autoComplete="off" defaultValue={layer.name} />
        <ColorFields slug={slug} layer={layer} choice={choice} onChange={setChoice} />
        <Field label={choice ? 'Color del resto' : 'Color de la capa'} name="color" type="color" defaultValue={layer.style.color} />
        <Field label={`Opacidad del relleno: ${opacity} %`} type="range" min={0} max={100} step={1}
          value={opacity} onChange={(event) => setOpacity(event.currentTarget.valueAsNumber)} />
        <label className="field">Contorno
          <select name="outline" defaultValue={layer.style.outline}>
            <option value="none">Sin contorno</option>
            <option value="solid">Continuo</option>
            <option value="dashed">Discontinuo</option>
          </select>
          <small>Las líneas se dibujan siempre. Discontinuo también las cambia a ellas.</small>
        </label>
        <label className="field">Icono de los marcadores
          <select name="icon" defaultValue={layer.style.icon ?? ''}>
            <option value="">Sin icono</option>
            {layerIcons.map((icon) => <option key={icon} value={icon}>{iconChoices[icon].label}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" name="visible" defaultChecked={layer.visible} />Visible al abrir el proyecto</label>
      </ActionForm>
      {confirming ? (
        <ActionForm label={`Eliminar ${layer.name}`} submit="Eliminar definitivamente" action={async () => {
          onSaved(await deleteLayer(slug, layer.id))
        }}>
          <p>Se borrarán la capa y sus datos para todas las cuentas. No se puede deshacer.</p>
          <button type="button" autoFocus onClick={() => setConfirming(false)}>Cancelar</button>
        </ActionForm>
      ) : <button type="button" onClick={() => setConfirming(true)}>Eliminar capa</button>}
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
      setOrder({ busy: false, error: false, text: `${layers[index].name}: posición ${index + step + 1} de ${layers.length}.` })
    } catch (error) {
      setOrder({ busy: false, error: true, text: messageOf(error) })
    }
  }

  return (
    <section>
      <h3>Capas</h3>
      <ImportForm project={project} map={map} onImported={onImported} />
      {layers.length === 0 && <p>Este proyecto aún no tiene capas.</p>}
      {layers.length > 1 && <small>La primera capa de la lista se dibuja encima de las demás.</small>}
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
            <button type="button" aria-label={`Subir ${layer.name}`} aria-disabled={index === 0}
              onClick={() => index > 0 && void move(index, -1)}>↑</button>
            <button type="button" aria-label={`Bajar ${layer.name}`} aria-disabled={index === layers.length - 1}
              onClick={() => index < layers.length - 1 && void move(index, 1)}>↓</button>
          </li>
        ))}
      </ul>
      <p className={order.error ? 'result error' : 'result'} role="status">{order.text}</p>
    </section>
  )
}
