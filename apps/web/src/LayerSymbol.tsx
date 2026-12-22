import { useEffect, useState } from 'react'
import { customIconId } from '../../../shared/viewer.ts'
import type { LayerIcon, LayerStyle } from '../../../shared/viewer.ts'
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

const Dot = ({ color }: { color: string }) => <i className="swatch" style={{ background: color }} aria-hidden="true" />

export function UploadedIcon({ slug, id, color, outline }: { slug: string; id: string; color: string; outline?: string }) {
  const svg = useIcon(slug, id)
  if (svg === null) return <Dot color={color} />
  return (
    <i className="symbol uploaded" aria-hidden="true">
      {svg && <img alt="" src={iconUrl(svg, { fill: color, outline }, 40)} />}
    </i>
  )
}

/** What a marker of the layer looks like, in small. */
export function LayerSymbol({ slug, color, style: { icon, iconOutline } }: {
  slug: string; color: string; style: Pick<LayerStyle, 'icon' | 'iconOutline'>
}) {
  if (!icon) return <Dot color={color} />
  const id = customIconId(icon)
  if (id) return <UploadedIcon slug={slug} id={id} color={color} outline={iconOutline} />
  const { Icon } = iconChoices[icon as LayerIcon]
  return (
    <i className="symbol" style={{ background: color, color: isLight(color) ? '#17171b' : '#fff' }} aria-hidden="true"><Icon size={12} /></i>
  )
}
