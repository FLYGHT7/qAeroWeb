import { useEffect, useState } from 'react'
import type { RefObject } from 'react'
import { isChartIcon, isCustomIcon, lineWidth } from '../../../shared/viewer.ts'
import type { ImportedLayer, LayerStyle, LayerSummary, MarkerIcon, Outline, ProjectIcon, ViewerProject } from '../../../shared/viewer.ts'
import { ApiError, updateLayer } from './api.ts'
import { ColorFields } from './ColorFields.tsx'
import { ActionForm, Field } from './forms.tsx'
import { IconSelect } from './IconSelect.tsx'
import type { IconStyle } from './IconSelect.tsx'
import { useIcon, useOutlined } from './LayerSymbol.tsx'
import { LabelFields } from './LabelFields.tsx'
import type { MapHandle } from './map-types.ts'
import { ShownFields } from './ShownFields.tsx'
import { parametersOf } from './svg-icon.ts'
import { useFields } from './use-fields.ts'
import type { Imports } from './use-imports.ts'
import { featureCount, formatNumber, t } from './language.ts'

function summary({ features, repaired, skipped }: ImportedLayer): string {
  return [
    featureCount(features),
    repaired && t('{count} with repaired geometry', { count: formatNumber(repaired) }),
    skipped && t('{count} without valid geometry, not imported', { count: formatNumber(skipped) }),
  ].filter(Boolean).join(' · ')
}

export function ImportForm({ project, map, imports: { busy, done, failed, waiting, add, skip, sendWithCode } }: {
  project: ViewerProject; map: RefObject<MapHandle | null>; imports: Imports
}) {
  const created = done.reduce((total, { result }) => total + result.layers.length, 0)
  const [pending] = waiting
  // The same problem in several files is said once.
  const problems = new Map<string, string[]>()
  for (const { file, message } of failed) problems.set(message, [...problems.get(message) ?? [], file.name])

  return (
    <>
      <Field label={t('Import files')} type="file" multiple required={false} accept=".kml,.kmz,.zip,.geojson,.json" disabled={busy !== null}
        hint={t('KML, KMZ, GeoJSON or zipped Shapefile, up to 25 MB each. You can also drop them on the map.')}
        onChange={({ currentTarget }) => {
          void add([...currentTarget.files ?? []])
          // Choosing the same file again must count as a change.
          currentTarget.value = ''
        }} />
      <p className="result" role="status">
        {busy ? busy.left > 0 ? t('Importing {name}… {count} more to go.', { name: busy.name, count: busy.left }) : t('Importing {name}…', { name: busy.name })
          : created === 1 ? t('1 layer created.') : created > 1 ? t('{count} layers created.', { count: created }) : ''}
      </p>
      {!busy && failed.length > 0 && (
        <div className="import-result" role="alert">
          {[...problems].map(([message, names]) => <p key={message} className="error">{names.join(', ')}: {message}</p>)}
          <button type="button" onClick={() => void add(failed.map(({ file }) => file))}>{t('Try again')}</button>
        </div>
      )}
      {!busy && pending && (
        <div className="import-result">
          <p>{pending.file.name}: {pending.message}</p>
          <ActionForm key={waiting.length} label={t('Import file')} submit={t('Import file')} action={(data) => sendWithCode(pending.file, String(data.get('epsg')).trim())}>
            <Field label={t('EPSG code of the file')} name="epsg" inputMode="numeric" pattern="\s*\d{4,6}\s*" autoComplete="off" autoFocus
              hint={t('Only the number. For example, 32616 for UTM zone 16N.')} />
          </ActionForm>
          <button type="button" onClick={() => skip(pending.file)}>{t('Do not import it')}</button>
        </div>
      )}
      {done.length > 0 && (
        <div className="import-results">
          {done.map(({ name, result }, index) => (
            <div key={index} className="import-result">
              {done.length > 1 && <strong>{name}</strong>}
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
          ))}
        </div>
      )}
    </>
  )
}

/** One of the viewer's icons or of the project's. Only some of the ones drawn whole can change their outline. */
function IconFields({ slug, icons, color, style, valueIcons, onChange }: {
  slug: string; icons: readonly ProjectIcon[]; color: string; style: IconStyle
  /** The icons of the values that have their own. */
  valueIcons: readonly MarkerIcon[]; onChange: (style: IconStyle) => void
}) {
  const svg = useIcon(slug, isCustomIcon(style.icon) || isChartIcon(style.icon) ? style.icon : undefined)
  const outlined = useOutlined(slug, [style.icon, ...valueIcons])

  return (
    <>
      <label className="field">{t('Marker icon')}
        <IconSelect slug={slug} icons={icons} value={style.icon} none={t('No icon')} shown={style} color={color}
          onChange={(icon) => onChange({ icon, iconOutline: valueIcons.length ? style.iconOutline : undefined })} />
        <small>{svg && !parametersOf(svg).fill ? t('This icon keeps its own colors.') : t('Add your own SVG icons in Project → Icons.')}</small>
      </label>
      {outlined && (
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
  const [hiddenFields, setHiddenFields] = useState(layer.hiddenFields.length ? layer.hiddenFields : undefined)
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
          hiddenFields: hiddenFields ?? [],
          table: data.has('table'),
          style: {
            color, fillOpacity: opacity / 100, by: choice, label,
            outline: data.get('outline') as Outline, lineWidth: width, ...icon,
          },
        }))
        return t('Layer saved.')
      }}>
        <Field label={t('Name')} name="name" maxLength={120} autoComplete="off" defaultValue={layer.name} />
        <ColorFields layer={layer} list={list} choice={choice} onChange={setChoice}
          slug={slug} icons={icons} icon={icon} />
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
        <IconFields slug={slug} icons={icons} color={choice?.colors[0]?.color ?? color} style={icon} onChange={setIcon}
          valueIcons={choice?.colors.flatMap((entry) => entry.icon ?? []) ?? []} />
        <LabelFields saved={layer.style.label} label={label} list={list} onChange={setLabel} />
        <ShownFields slug={slug} layerId={layer.id} hidden={hiddenFields} onChange={setHiddenFields} />
        <label className="check"><input type="checkbox" name="table" defaultChecked={layer.table} />{t('Let people open the attribute table')}</label>
        <label className="check"><input type="checkbox" name="visible" defaultChecked={layer.visible} />{t('Visible when the project opens')}</label>
      </ActionForm>
    </div>
  )
}
