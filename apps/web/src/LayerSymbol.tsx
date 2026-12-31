import { useEffect, useState } from 'react'
import { isChartIcon, isCustomIcon } from '../../../shared/viewer.ts'
import type { LayerStyle, MarkerIcon, Shape } from '../../../shared/viewer.ts'
import { iconUrl, loadIcon } from './icon-image.ts'
import type { SvgIcon } from './icon-image.ts'
import { iconChoices } from './icons.tsx'
import { parametersOf } from './svg-icon.ts'
import { isLight } from './symbology.ts'

/** The text of an SVG icon. `undefined` while it loads, `null` if it could not. */
export function useIcon(slug: string, icon: SvgIcon | undefined): string | null | undefined {
  const [loaded, setLoaded] = useState<{ icon: SvgIcon; svg: string | null }>()
  useEffect(() => {
    if (!icon) return
    let active = true
    const finish = (svg: string | null) => { if (active) setLoaded({ icon, svg }) }
    loadIcon(slug, icon).then(finish, () => finish(null))
    return () => { active = false }
  }, [slug, icon])
  return loaded?.icon === icon ? loaded?.svg : undefined
}

/** Whether some of these icons lets its outline change color. */
export function useOutlined(slug: string, icons: readonly (MarkerIcon | undefined)[]): boolean {
  const [outlined, setOutlined] = useState('')
  const key = [...new Set(icons)].filter((icon) => isCustomIcon(icon) || isChartIcon(icon)).join()
  useEffect(() => {
    if (!key) return
    let active = true
    void Promise.all(key.split(',').map((icon) => loadIcon(slug, icon as SvgIcon).then((svg) => parametersOf(svg).outline, () => false)))
      .then((found) => { if (active && found.includes(true)) setOutlined(key) })
    return () => { active = false }
  }, [slug, key])
  return key !== '' && outlined === key
}

/** A dot, a line or an area. With several colors, a stripe of each. */
function Swatch({ shape, colors }: { shape: Shape; colors: readonly string[] }) {
  const stops = colors.map((color, index) => `${color} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`)
  return <i className={`swatch ${shape}`} style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} aria-hidden="true" />
}

export function WholeIcon({ slug, icon, color, outline }: { slug: string; icon: SvgIcon; color: string; outline?: string }) {
  const svg = useIcon(slug, icon)
  if (svg === null) return <Swatch shape="point" colors={[color]} />
  return (
    <i className="symbol uploaded" aria-hidden="true">
      {svg && <img alt="" src={iconUrl(svg, { fill: color, outline }, 40)} />}
    </i>
  )
}

interface SymbolProps { slug: string; colors: readonly string[]; style: Pick<LayerStyle, 'icon' | 'iconOutline'> }

function MarkerSymbol({ slug, colors, style: { icon, iconOutline } }: SymbolProps) {
  if (!icon) return <Swatch shape="point" colors={colors} />
  const [color] = colors
  if (isCustomIcon(icon) || isChartIcon(icon)) return <WholeIcon slug={slug} icon={icon} color={color} outline={iconOutline} />
  const { Icon } = iconChoices[icon]
  return (
    <i className="symbol" style={{ background: color, color: isLight(color) ? '#17171b' : '#fff' }} aria-hidden="true"><Icon size={12} /></i>
  )
}

/** What the features of a layer look like, in small: its markers, its lines and its areas. Without `shapes`, a marker. */
export function LayerSymbol({ shapes = [], ...marker }: SymbolProps & { shapes?: readonly Shape[] }) {
  const symbols = (shapes.length ? shapes : ['point'] as const).map((shape) => shape === 'point'
    ? <MarkerSymbol key={shape} {...marker} /> : <Swatch key={shape} shape={shape} colors={marker.colors} />)
  return symbols.length === 1 ? symbols[0] : <i className="symbols">{symbols}</i>
}
