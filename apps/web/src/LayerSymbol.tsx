import { useEffect, useState } from 'react'
import { customIconId } from '../../../shared/viewer.ts'
import type { LayerIcon, LayerStyle, Shape } from '../../../shared/viewer.ts'
import { iconUrl, loadIcon } from './icon-image.ts'
import { iconChoices } from './icons.tsx'
import { isLight } from './symbology.ts'

/** The text of an uploaded icon. `undefined` while it loads, `null` if it could not. */
export function useIcon(slug: string, id: string | undefined): string | null | undefined {
  const [loaded, setLoaded] = useState<{ id: string; svg: string | null }>()
  useEffect(() => {
    if (!id) return
    let active = true
    const finish = (svg: string | null) => { if (active) setLoaded({ id, svg }) }
    loadIcon(slug, id).then(finish, () => finish(null))
    return () => { active = false }
  }, [slug, id])
  return loaded?.id === id ? loaded?.svg : undefined
}

/** A dot, a line or an area. With several colors, a stripe of each. */
function Swatch({ shape, colors }: { shape: Shape; colors: readonly string[] }) {
  const stops = colors.map((color, index) => `${color} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`)
  return <i className={`swatch ${shape}`} style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} aria-hidden="true" />
}

export function UploadedIcon({ slug, id, color, outline }: { slug: string; id: string; color: string; outline?: string }) {
  const svg = useIcon(slug, id)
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
  const id = customIconId(icon)
  if (id) return <UploadedIcon slug={slug} id={id} color={color} outline={iconOutline} />
  const { Icon } = iconChoices[icon as LayerIcon]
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
