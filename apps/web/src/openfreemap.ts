import { Credit, Event, WebMercatorTilingScheme } from 'cesium'
import type { ImageryProvider } from 'cesium'
import { Map as MapLibre, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { OpenFreeMapStyle } from '../../../shared/viewer.ts'

setWorkerUrl(workerUrl)

/** MapLibre's tiles are this wide, in pixels. */
const size = 512
/** What is drawn around each tile and cut off, so that the names on its edges match the ones of its neighbors. */
const margin = 128
/** Beyond these, Cesium asks again later, and by then it only asks for what is still in view. */
const maximumPending = 4

interface Job { x: number; y: number; level: number; done: (image: HTMLCanvasElement) => void; fail: (error: unknown) => void }

/**
 * OpenFreeMap only publishes vector maps, and Cesium draws images. A hidden MapLibre map draws each tile,
 * one at a time, and Cesium gets a copy.
 */
export class OpenFreeMap {
  readonly tilingScheme = new WebMercatorTilingScheme()
  readonly rectangle = this.tilingScheme.rectangle
  readonly tileWidth = size
  readonly tileHeight = size
  readonly minimumLevel = 0
  readonly maximumLevel = 18
  readonly hasAlphaChannel = false
  readonly errorEvent = new Event()
  readonly credit = new Credit('<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>', true)
  readonly tileDiscardPolicy = undefined
  readonly proxy = undefined
  #host = document.createElement('div')
  #map: MapLibre
  #jobs: Job[] = []
  /** Why the style did not load. Without it, no tile can be drawn. */
  #broken: unknown

  constructor(style: OpenFreeMapStyle) {
    this.#host.className = 'basemap-source'
    this.#host.inert = true
    this.#host.style.width = this.#host.style.height = `${size + 2 * margin}px`
    document.body.append(this.#host)
    this.#map = new MapLibre({
      container: this.#host, style: `https://tiles.openfreemap.org/styles/${style}`,
      interactive: false, attributionControl: false, trackResize: false, fadeDuration: 0, pixelRatio: 1,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      // The tiles next to the poles are centered too.
      transformConstrain: (center, zoom) => ({ center, zoom }),
    })
    // Seen from this far, tall buildings do not lean away from the center of each tile.
    this.#map.setVerticalFieldOfView(1)
    let styled = false
    this.#map.once('style.load', () => { styled = true })
    this.#map.on('error', ({ error }) => {
      this.errorEvent.raiseEvent(error)
      if (styled) return
      this.#broken = error
      for (const { fail } of this.#jobs.splice(0)) fail(error)
    })
    this.#map.on('idle', () => this.#finish())
  }

  requestImage(x: number, y: number, level: number): Promise<HTMLCanvasElement> | undefined {
    if (this.#broken) return Promise.reject(this.#broken)
    if (this.#jobs.length >= maximumPending) return undefined
    return new Promise((done, fail) => {
      this.#jobs.push({ x, y, level, done, fail })
      if (this.#jobs.length === 1) this.#draw()
    })
  }

  getTileCredits = () => undefined
  pickFeatures = () => undefined

  #draw() {
    const { x, y, level } = this.#jobs[0]
    const tiles = 2 ** level
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / tiles))) * 180 / Math.PI
    this.#map.jumpTo({ center: [(x + 0.5) / tiles * 360 - 180, latitude], zoom: level })
    this.#map.triggerRepaint()
  }

  #finish() {
    const job = this.#jobs.shift()
    if (!job) return
    const image = document.createElement('canvas')
    image.width = image.height = size
    image.getContext('2d')!.drawImage(this.#map.getCanvas(), -margin, -margin)
    job.done(image)
    if (this.#jobs.length) this.#draw()
  }

  destroy() {
    this.#jobs = []
    this.#map.remove()
    this.#host.remove()
  }
}

export const openFreeMap = (style: OpenFreeMapStyle) => new OpenFreeMap(style) as unknown as ImageryProvider & { destroy: () => void }
