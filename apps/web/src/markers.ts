import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { isChartIcon, isCustomIcon } from '../../../shared/viewer.ts'
import type { LayerIcon, LayerStyle } from '../../../shared/viewer.ts'
import { drawIcon, loadIcon } from './icon-image.ts'
import { iconChoices } from './icons.tsx'
import { parametersOf } from './svg-icon.ts'
import { isLight } from './symbology.ts'

/** Size on screen. The drawing has twice the resolution. */
export const markerSize = 28
const glyphSize = 16
/** Icons drawn whole have no circle, and their lines need more room. */
const wholeSize = 32

type Glyphs = Record<'light' | 'dark', HTMLImageElement>

async function load(icon: LayerIcon, color: string): Promise<HTMLImageElement> {
  const svg = renderToStaticMarkup(createElement(iconChoices[icon].Icon, { size: glyphSize * 2, color, strokeWidth: 2.4 }))
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
  await image.decode()
  return image
}

async function loadGlyphs(icon: LayerIcon): Promise<Glyphs> {
  const [light, dark] = await Promise.all([load(icon, '#ffffff'), load(icon, '#17171b')])
  return { light, dark }
}

/** Circle in the layer color with its symbol, light or dark depending on contrast. */
function drawMarker(glyphs: Glyphs, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = markerSize * 2
  const context = canvas.getContext('2d')!
  const light = isLight(color)
  context.arc(markerSize, markerSize, markerSize - 3, 0, Math.PI * 2)
  context.fillStyle = color
  context.fill()
  context.lineWidth = 3
  context.strokeStyle = light ? '#17171b' : '#ffffff'
  context.stroke()
  context.drawImage(light ? glyphs.dark : glyphs.light, markerSize - glyphSize, markerSize - glyphSize, glyphSize * 2, glyphSize * 2)
  return canvas
}

export interface Markers {
  /** Side on screen, in pixels. */
  size: number
  draw: (color: string) => HTMLCanvasElement
}

/** Prepares the markers of a layer in all its colors. Without an icon, or if it cannot be read, the map uses pins. */
export async function loadMarkers(slug: string, { icon, iconOutline, color, by }: LayerStyle): Promise<Markers | undefined> {
  if (!icon) return undefined
  if (!isCustomIcon(icon) && !isChartIcon(icon)) {
    const glyphs = await loadGlyphs(icon)
    return { size: markerSize, draw: (css) => drawMarker(glyphs, css) }
  }
  try {
    const svg = await loadIcon(slug, icon)
    // An icon with fixed colors looks the same in all of them.
    const colors = parametersOf(svg).fill ? [...new Set([color, ...(by?.colors ?? []).map((entry) => entry.color)])] : [color]
    const drawings = new Map(await Promise.all(colors.map(async (fill) =>
      [fill, await drawIcon(svg, { fill, outline: iconOutline }, wholeSize * 2)] as const)))
    return { size: wholeSize, draw: (css) => drawings.get(css) ?? drawings.get(color)! }
  } catch (error) {
    console.error(error)
    return undefined
  }
}
