import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import {
  Cartesian2, Cartesian3, Cartographic, Color, ConstantProperty, EllipsoidTerrainProvider, GeoJsonDataSource, HeightReference,
  ImageryLayer, JulianDate, Math as CesiumMath, OpenStreetMapImageryProvider, PolylineDashMaterialProperty,
  Rectangle, SceneMode, UrlTemplateImageryProvider, Viewer,
} from 'cesium'
import type { Bounds, LayerSummary } from '../../../shared/viewer.ts'
import { getLayer } from './api.ts'
import type { Basemap, LayerReport, MapHandle, MapMode } from './map-types.ts'

interface Props {
  /** Cambiar el proyecto o su encuadre reinicia el mapa. Cambiar las capas no. */
  slug: string
  initialBounds: Bounds
  /** La primera se dibuja encima. */
  layers: readonly LayerSummary[]
  map: RefObject<MapHandle | null>
  enabled: ReadonlySet<string>
  mode: MapMode
  basemap: Basemap
  onLayerReport: (id: string, report: LayerReport) => void
  onBasemapError: (error: string) => void
  onMapError: (error: string) => void
}

interface LoadedLayer {
  style: string
  source?: GeoJsonDataSource
  /** Dibujo con el estilo anterior. Se retira cuando el nuevo está listo. */
  previous?: GeoJsonDataSource
  failed?: boolean
}

function goTo(viewer: Viewer, [west, south, east, north]: Bounds) {
  // Un punto no tiene extensión: se deja un margen mínimo a su alrededor.
  const margin = Math.max((east - west) * 0.15, (north - south) * 0.15, 0.005)
  viewer.camera.setView({ destination: Rectangle.fromDegrees(
    Math.max(west - margin, -180), Math.max(south - margin, -90), Math.min(east + margin, 180), Math.min(north + margin, 90),
  ) })
  viewer.scene.requestRender()
}

function readView(viewer: Viewer): Bounds | null {
  const { camera, canvas, mode } = viewer.scene
  let view: Rectangle | undefined
  if (mode === SceneMode.SCENE2D) {
    // computeViewRectangle no da resultado en 2D. Aquí bastan dos esquinas opuestas.
    const corners = [new Cartesian2(0, canvas.clientHeight), new Cartesian2(canvas.clientWidth, 0)]
      .map((corner) => camera.pickEllipsoid(corner))
    if (!corners[0] || !corners[1]) return null
    const [southWest, northEast] = corners.map((corner) => Cartographic.fromCartesian(corner!))
    view = new Rectangle(southWest.longitude, southWest.latitude, northEast.longitude, northEast.latitude)
  } else {
    view = camera.computeViewRectangle()
  }
  if (!view) return null
  const [west, south, east, north] = [view.west, view.south, view.east, view.north]
    .map((value) => Number(CesiumMath.toDegrees(value).toFixed(6)))
  return west < east && south < north ? [west, south, east, north] : null
}

function styleSource(source: GeoJsonDataSource, layer: LayerSummary, color: Color) {
  const now = JulianDate.now()
  for (const entity of [...source.entities.values]) {
    if (entity.billboard) {
      entity.billboard.heightReference = new ConstantProperty(HeightReference.CLAMP_TO_GROUND)
    }
    if (!layer.style.dashed) continue
    if (entity.polyline) {
      entity.polyline.material = new PolylineDashMaterialProperty({ color, dashLength: 12 })
    }
    if (!entity.polygon) continue
    const hierarchy = entity.polygon.hierarchy?.getValue(now)
    if (!hierarchy?.positions.length) continue
    const positions: Cartesian3[] = hierarchy.positions
    source.entities.add({
      polyline: {
        positions: [...positions, positions[0]],
        clampToGround: true,
        width: 2,
        material: new PolylineDashMaterialProperty({ color, dashLength: 12 }),
      },
    })
  }
}

function waitForFrame(viewer: Viewer, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let ready = false
    function cleanUp() {
      clearTimeout(timeout)
      unsubscribe()
      signal.removeEventListener('abort', abort)
    }
    function abort() {
      cleanUp()
      reject(signal.reason)
    }
    const unsubscribe = viewer.scene.postRender.addEventListener(() => {
      if (!ready) {
        // The display's ready flag stays true after its first load. Check the
        // current layer update, then wait for the frame that draws that update.
        ready = viewer.dataSourceDisplay.update(viewer.clock.currentTime)
        viewer.scene.requestRender()
        return
      }
      cleanUp()
      resolve()
    })
    const timeout = setTimeout(() => {
      cleanUp()
      reject(new Error('Cesium no terminó de dibujar la capa.'))
    }, 20_000)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else viewer.scene.requestRender()
  })
}

export default function MapView({
  slug, initialBounds, layers, map, enabled, mode, basemap, onLayerReport, onBasemapError, onMapError,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const activeViewer = useRef<Viewer | null>(null)
  const loaded = useRef(new Map<string, LoadedLayer>())
  const current = useRef({ layers, enabled })
  const pending = useRef<AbortController | null>(null)

  useEffect(() => {
    const container = document.createElement('div')
    container.className = 'map-canvas'
    host.current?.append(container)
    const abort = new AbortController()
    const entries = loaded.current
    let viewer: Viewer
    try {
      viewer = new Viewer(container, {
        animation: false, timeline: false, baseLayerPicker: false,
        homeButton: false, geocoder: false, fullscreenButton: false,
        sceneModePicker: false, navigationHelpButton: false, selectionIndicator: false,
        infoBox: false, baseLayer: false, terrainProvider: new EllipsoidTerrainProvider(),
        sceneMode: SceneMode.SCENE2D, requestRenderMode: true, maximumRenderTimeChange: Infinity,
      })
      viewer.camera.setView({ destination: Rectangle.fromDegrees(...initialBounds) })
    } catch (error) {
      console.error(error)
      onMapError('No se pudo iniciar el mapa. Verifica que WebGL esté disponible.')
      container.remove()
      return
    }
    pending.current = abort
    activeViewer.current = viewer
    const handle: MapHandle = { readView: () => readView(viewer), goTo: (bounds) => goTo(viewer, bounds) }
    map.current = handle
    return () => {
      if (map.current === handle) map.current = null
      abort.abort()
      entries.clear()
      activeViewer.current = null
      pending.current = null
      viewer.destroy()
      container.remove()
    }
  }, [slug, initialBounds, map, onMapError])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer) return
    const target = mode === '2D' ? SceneMode.SCENE2D : SceneMode.SCENE3D
    if (viewer.scene.mode === target) return

    const bounds = Rectangle.fromDegrees(...(readView(viewer) ?? initialBounds))
    if (target === SceneMode.SCENE2D) viewer.scene.morphTo2D(0)
    else viewer.scene.morphTo3D(0)
    viewer.camera.setView({ destination: bounds })
    viewer.scene.requestRender()
  }, [mode, slug, initialBounds])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer) return
    onBasemapError('')
    const provider = basemap === 'streets'
      ? new OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/' })
      : new UrlTemplateImageryProvider({
        url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
        maximumLevel: 15,
        credit: 'Sentinel-2 cloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
      })
    const unsubscribe = provider.errorEvent.addEventListener(() => {
      onBasemapError('Algunas teselas del mapa base no cargaron. Las capas del proyecto siguen disponibles.')
    })
    const imagery = new ImageryLayer(provider)
    viewer.imageryLayers.add(imagery)
    viewer.scene.requestRender()
    return () => {
      unsubscribe()
      if (!viewer.isDestroyed()) {
        viewer.imageryLayers.remove(imagery, true)
        viewer.scene.requestRender()
      }
    }
  }, [basemap, slug, initialBounds, onBasemapError])

  useEffect(() => {
    current.current = { layers, enabled }
    const viewer = activeViewer.current
    const signal = pending.current?.signal
    if (!viewer || !signal) return
    const { scene, dataSources } = viewer
    const entries = loaded.current

    function discard(entry: LoadedLayer) {
      for (const source of [entry.source, entry.previous]) if (source) dataSources.remove(source, true)
      entry.source = entry.previous = undefined
    }

    /** Deja arriba la primera capa de la lista. */
    function sort() {
      for (const { id } of [...current.current.layers].reverse()) {
        const entry = entries.get(id)
        for (const source of [entry?.previous, entry?.source]) {
          if (source && dataSources.contains(source)) dataSources.raiseToTop(source)
        }
      }
    }

    const ids = new Set(layers.map(({ id }) => id))
    for (const [id, entry] of entries) {
      if (ids.has(id)) continue
      entries.delete(id)
      discard(entry)
    }

    for (const layer of layers) {
      const visible = enabled.has(layer.id)
      const style = JSON.stringify(layer.style)
      let existing = entries.get(layer.id)
      if (existing && !visible && (existing.failed || existing.style !== style)) {
        entries.delete(layer.id)
        discard(existing)
        existing = undefined
      }
      if (existing?.source) existing.source.show = visible
      if (existing?.previous) existing.previous.show = visible
      if (!visible || existing?.style === style) continue

      if (existing?.source && existing.previous) dataSources.remove(existing.previous, true)
      const entry: LoadedLayer = { style, previous: existing?.source ?? existing?.previous }
      entries.set(layer.id, entry)
      onLayerReport(layer.id, { state: 'loading' })
      void loadLayer(layer, entry)
    }
    sort()
    scene.requestRender()

    async function loadLayer(layer: LayerSummary, entry: LoadedLayer) {
      if (!viewer || !signal) return
      // La capa pudo eliminarse o cambiar de estilo mientras se descargaba.
      const stale = () => signal.aborted || entries.get(layer.id) !== entry
      const start = performance.now()
      try {
        const res = await getLayer(slug, layer.id, signal)
        const bytes = await res.arrayBuffer()
        const downloadMs = performance.now() - start
        const data: object = JSON.parse(new TextDecoder().decode(bytes))
        const color = Color.fromCssColorString(layer.style.color)
        const source = await GeoJsonDataSource.load(data, {
          clampToGround: true,
          markerColor: color,
          markerSize: 28,
          stroke: layer.style.dashed ? Color.TRANSPARENT : color,
          strokeWidth: 1.5,
          fill: color.withAlpha(layer.style.fillOpacity),
        })
        if (stale()) return
        styleSource(source, layer, color)
        entry.source = source
        source.show = current.current.enabled.has(layer.id)
        await dataSources.add(source)
        if (stale()) {
          if (!signal.aborted && entry.source) dataSources.remove(entry.source, true)
          return
        }
        sort()
        await waitForFrame(viewer, signal)
        if (stale()) return
        if (entry.previous) dataSources.remove(entry.previous, true)
        entry.previous = undefined
        scene.requestRender()
        onLayerReport(layer.id, {
          state: 'ready', bytes: bytes.byteLength, downloadMs, renderMs: performance.now() - start,
        })
      } catch (error) {
        if (stale()) return
        discard(entry)
        entry.failed = true
        onLayerReport(layer.id, {
          state: 'error', message: error instanceof Error ? error.message : 'No se pudo cargar la capa.',
        })
        scene.requestRender()
      }
    }
  }, [slug, initialBounds, layers, enabled, onLayerReport])

  return <div ref={host} className="map-host" aria-label="Mapa del proyecto" />
}
