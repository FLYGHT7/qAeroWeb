import { chartIcons, layerIcons } from '../../../shared/viewer.ts'
import type { LayerStyle, MarkerIcon, ProjectIcon } from '../../../shared/viewer.ts'
import { chartIconLabels, iconChoices } from './icons.tsx'
import { LayerSymbol } from './LayerSymbol.tsx'
import { t } from './language.ts'

export type IconStyle = Pick<LayerStyle, 'icon' | 'iconOutline'>

/** A list with the viewer's icons and the project's, and how the chosen one looks. */
export function IconSelect({ slug, icons, value, none, shown, color, onChange, ...select }: {
  slug: string; icons: readonly ProjectIcon[]
  value: MarkerIcon | undefined
  /** The text for not choosing any. */
  none: string
  /** What the markers look like. */
  shown: IconStyle; color: string
  onChange: (icon: MarkerIcon | undefined) => void; 'aria-label'?: string
}) {
  return (
    <span className="icon-choice">
      <select {...select} value={value ?? ''} onChange={(event) => onChange((event.currentTarget.value || undefined) as MarkerIcon | undefined)}>
        <option value="">{none}</option>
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
      <LayerSymbol slug={slug} colors={[color]} style={shown} />
    </span>
  )
}
