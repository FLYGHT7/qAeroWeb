import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { LayerIcon } from '../../../shared/viewer.ts'
import { iconChoices } from './icons.tsx'
import { isLight } from './symbology.ts'

/** Tamaño en pantalla. El dibujo tiene el doble de resolución. */
export const markerSize = 28
const glyphSize = 16

type Glyphs = Record<'light' | 'dark', HTMLImageElement>

async function load(icon: LayerIcon, color: string): Promise<HTMLImageElement> {
  const svg = renderToStaticMarkup(createElement(iconChoices[icon].Icon, { size: glyphSize * 2, color, strokeWidth: 2.4 }))
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
  await image.decode()
  return image
}

export async function loadGlyphs(icon: LayerIcon): Promise<Glyphs> {
  const [light, dark] = await Promise.all([load(icon, '#ffffff'), load(icon, '#17171b')])
  return { light, dark }
}

/** Círculo del color de la capa con su símbolo, claro u oscuro según contraste. */
export function drawMarker(glyphs: Glyphs, color: string): HTMLCanvasElement {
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
