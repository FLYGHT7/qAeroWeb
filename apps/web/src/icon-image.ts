import { customIconId } from '../../../shared/viewer.ts'
import type { ChartIcon, CustomIcon } from '../../../shared/viewer.ts'
import { getIcon } from './api.ts'
import { fillParameters } from './svg-icon.ts'
import type { IconColors } from './svg-icon.ts'

/** The icons drawn whole: the uploaded ones and the ones for charts. */
export type SvgIcon = ChartIcon | CustomIcon

/** Each one is downloaded when it is first used. */
const chartFiles = import.meta.glob<string>('./chart-icons/*.svg', { query: '?raw', import: 'default' })

/** An icon never changes, so it is downloaded once. */
const downloads = new Map<string, Promise<string>>()

export function loadIcon(slug: string, icon: SvgIcon): Promise<string> {
  let download = downloads.get(icon)
  if (!download) {
    const id = customIconId(icon)
    download = id ? getIcon(slug, id).then(({ svg }) => svg) : chartFiles[`./chart-icons/${icon}.svg`]()
    downloads.set(icon, download)
    download.catch(() => downloads.delete(icon))
  }
  return download
}

export function rememberIcons(icons: readonly { id: string; svg: string }[]) {
  for (const { id, svg } of icons) downloads.set(`svg:${id}`, Promise.resolve(svg))
}

/**
 * Address of the icon with its colors, for an image. It is never added to the page as a document:
 * as an image, the browser runs nothing in it and loads nothing external.
 */
export function iconUrl(svg: string, colors: IconColors, size: number): string {
  const file = new DOMParser().parseFromString(fillParameters(svg, colors), 'image/svg+xml')
  const root = file.documentElement
  if (root.localName !== 'svg' || file.getElementsByTagName('parsererror').length) throw new Error('The SVG is malformed.')
  const length = (name: string) => Number.parseFloat(root.getAttribute(name)?.endsWith('%') ? '' : root.getAttribute(name) ?? '')
  let [, , width, height] = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (!(width > 0 && height > 0)) {
    width = length('width') || size
    height = length('height') || size
    root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }
  // Without a size of its own, some browsers do not draw it on a canvas.
  const scale = size / Math.max(width, height)
  root.setAttribute('width', String(width * scale))
  root.setAttribute('height', String(height * scale))
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(file))}`
}

/** The icon centered on a square. */
export async function drawIcon(svg: string, colors: IconColors, size: number): Promise<HTMLCanvasElement> {
  const image = new Image()
  image.src = iconUrl(svg, colors, size)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  canvas.getContext('2d')!.drawImage(image, (size - image.width) / 2, (size - image.height) / 2, image.width, image.height)
  return canvas
}

/** Whether something of the icon can be seen. */
export async function isVisible(svg: string): Promise<boolean> {
  const canvas = await drawIcon(svg, { fill: '#000000' }, 64)
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  return data.some((value, index) => index % 4 === 3 && value > 0)
}
