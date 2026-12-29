import { useEffect, useState } from 'react'
import type { RefObject } from 'react'
import { flushSync } from 'react-dom'
import { chartIcons, isChartIcon, isCustomIcon, layerIcons, lineWidth } from '../../../shared/viewer.ts'
import type { ImportedLayer, ImportResult, LayerStyle, LayerSummary, Outline, ProjectIcon, ViewerProject } from '../../../shared/viewer.ts'
import { ApiError, importFile, updateLayer } from './api.ts'
import { ColorFields } from './ColorFields.tsx'
import { ActionForm, Field } from './forms.tsx'
import { chartIconLabels, iconChoices } from './icons.tsx'
import { LayerSymbol, useIcon } from './LayerSymbol.tsx'
import { LabelFields } from './LabelFields.tsx'
import type { MapHandle } from './map-types.ts'
import { parametersOf } from './svg-icon.ts'
import { useFields } from './use-fields.ts'
import { featureCount, formatNumber, t } from './language.ts'

const maximumBytes = 25 * 1024 * 1024

function summary({ features, repaired, skipped }: ImportedLayer): string {
  return [
    featureCount(features),
    repaired && t('{count} with repaired geometry', { count: formatNumber(repaired) }),
    skipped && t('{count} without valid geometry, not imported', { count: formatNumber(skipped) }),
  ].filter(Boolean).join(' · ')
}

export function ImportForm({ project, map, onImported }: {
  project: ViewerProject; map: RefObject<MapHandle | null>; onImported: (result: ImportResult) => void
}) {
  const [needsEpsg, setNeedsEpsg] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <>
      <ActionForm label={t('Import file')} submit={needsEpsg ? t('Import file') : t('Try again')} automatic={!needsEpsg} resetOnSuccess action={async (data) => {
        setResult(null)
        const file = data.get('file') as File
        if (file.size > maximumBytes) throw new ApiError(413, t('The file is larger than 25 MB. Simplify or split the layer.'))
        setBusy(true)
        try {
          const next = await importFile(project.slug, file, String(data.get('epsg') ?? '').trim())
          setNeedsEpsg(false)
          setResult(next)
          onImported(next)
          return next.layers.length === 1 ? t('1 layer created.') : t('{count} layers created.', { count: next.layers.length })
        } catch (error) {
          if (error instanceof ApiError && error.needsEpsg) setNeedsEpsg(true)
          throw error
        } finally {
          setBusy(false)
        }
      }}>
        <Field label={t('Import file')} name="file" type="file" accept=".kml,.kmz,.zip,.geojson,.json" disabled={busy}
          hint={t('KML, KMZ, GeoJSON or zipped Shapefile, up to 25 MB.')}
          onChange={(event) => {
            const { form } = event.currentTarget
            // The code of the previous file must be gone before sending this one.
            flushSync(() => { setNeedsEpsg(false); setResult(null) })
            form?.requestSubmit()
          }} />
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

type IconStyle = Pick<LayerStyle, 'icon' | 'iconOutline'>

/** One of the viewer's icons or of the project's. Only some of the ones drawn whole can change their outline. */
function IconFields({ slug, icons, color, style, onChange }: {
  slug: string; icons: readonly ProjectIcon[]; color: string; style: IconStyle; onChange: (style: IconStyle) => void
}) {
  const svg = useIcon(slug, isCustomIcon(style.icon) || isChartIcon(style.icon) ? style.icon : undefined)
  const parameters = svg ? parametersOf(svg) : undefined

  return (
    <>
      <label className="field">{t('Marker icon')}
        <span className="icon-choice">
          <select value={style.icon ?? ''} onChange={(event) => onChange({ icon: (event.currentTarget.value || undefined) as LayerStyle['icon'] })}>
            <option value="">{t('No icon')}</option>
            <optgroup label={t('Included')}>
              {layerIcons.map((icon) => <option key={icon} value={icon}>{t(iconChoices[icon].label)}</option>)}
            </optgroup>
            <optgroup label={t('Aeronautical charts')}>
              {chartIcons.map((icon) => <option key={icon} value={icon}>{t(chartIconLabels[icon])}</option>)}
            </optgroup>
            {icons.length > 0 && (
              <optgroup label={t('This project')}>
                {icons.map((icon) => <option key={icon.id} value={`svg:${icon.id}`}>{icon.name}</option>)}
              </optgroup>
            )}
          </select>
          <LayerSymbol slug={slug} colors={[color]} style={style} />
        </span>
        <small>{parameters && !parameters.fill ? t('This icon keeps its own colors.') : t('Add your own SVG icons in Project → Icons.')}</small>
      </label>
      {parameters?.outline && (
        <div className="icon-outline">
          <Field label={t('Icon outline')} type="color" required={false} value={style.iconOutline ?? '#000000'}
            hint={style.iconOutline ? undefined : t('The icon keeps its own outline until you choose a color.')}
            onChange={(event) => onChange({ ...style, iconOutline: event.currentTarget.value })} />
          {style.iconOutline && (
            <button type="button" onClick={() => onChange({ icon: style.icon })}>{t('Use the original outline')}</button>
          )}
        </div>
      )}
    </>
  )
}

export function LayerEditor({ slug, icons, layer, onOpacity, onSaved }: {
  slug: string; icons: readonly ProjectIcon[]; layer: LayerSummary
  /** Shows an opacity on the map before it is saved. Without it, the saved one. */
  onOpacity: (layerId: string, opacity?: number) => void; onSaved: (project: ViewerProject) => void
}) {
  const [choice, setChoice] = useState(layer.style.by)
  const [label, setLabel] = useState(layer.style.label)
  const list = useFields(slug, layer.id, choice !== undefined || label !== undefined)
  const [icon, setIcon] = useState<IconStyle>({ icon: layer.style.icon, iconOutline: layer.style.iconOutline })
  const [color, setColor] = useState(layer.style.color)
  const [opacity, setOpacity] = useState(Math.round(layer.style.fillOpacity * 100))
  const { shapes } = layer
  const [width, setWidth] = useState(layer.style.lineWidth)
  const shownWidth = width ?? (shapes.includes('line') ? lineWidth.line : lineWidth.outline)
  // Closing the panel discards what was not saved, on the map too.
  useEffect(() => () => onOpacity(layer.id), [layer.id, onOpacity])

  return (
    <div className="layer-editor">
      <ActionForm label={t('Edit {name}', { name: layer.name })} submit={t('Save layer')} action={async (data) => {
        if (choice && !choice.field) throw new ApiError(422, t('Choose an attribute or go back to One color.'))
        if (label && !label.field) throw new ApiError(422, t('Choose an attribute for the labels, or turn them off.'))
        onSaved(await updateLayer(slug, layer.id, {
          name: String(data.get('name')),
          visible: data.has('visible'),
          style: {
            color, fillOpacity: opacity / 100, by: choice, label,
            outline: data.get('outline') as Outline, lineWidth: width, ...icon,
          },
        }))
        return t('Layer saved.')
      }}>
        <Field label={t('Name')} name="name" maxLength={120} autoComplete="off" defaultValue={layer.name} />
        <ColorFields layer={layer} list={list} choice={choice} onChange={setChoice} />
        <Field label={choice ? t('Color for the rest') : t('Layer color')} name="color" type="color"
          value={color} onChange={(event) => setColor(event.currentTarget.value)} />
        <Field label={t('Fill opacity: {value}%', { value: opacity })} type="range" min={0} max={100} step={1}
          value={opacity} onChange={({ currentTarget: { valueAsNumber } }) => { setOpacity(valueAsNumber); onOpacity(layer.id, valueAsNumber / 100) }} />
        <label className="field">{t('Outline')}
          <select name="outline" defaultValue={layer.style.outline}>
            <option value="none">{t('No outline')}</option>
            <option value="solid">{t('Solid')}</option>
            <option value="dashed">{t('Dashed')}</option>
          </select>
          <small>{t('Lines are always drawn. Dashed changes them too.')}</small>
        </label>
        {shapes.some((shape) => shape !== 'point') && (
          <Field label={t('Line thickness: {value} px', { value: formatNumber(shownWidth) })} type="range"
            min={lineWidth.minimum} max={lineWidth.maximum} step={0.5} hint={t('For the lines and the outline of the areas.')}
            value={shownWidth} onChange={(event) => setWidth(event.currentTarget.valueAsNumber)} />
        )}
        <IconFields slug={slug} icons={icons} color={choice?.colors[0]?.color ?? color} style={icon} onChange={setIcon} />
        <LabelFields saved={layer.style.label} label={label} list={list} onChange={setLabel} />
        <label className="check"><input type="checkbox" name="visible" defaultChecked={layer.visible} />{t('Visible when the project opens')}</label>
      </ActionForm>
    </div>
  )
}
