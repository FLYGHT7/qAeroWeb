import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import {
  CallbackProperty, CameraEventType, Cartesian2, Cartesian3, Cartographic, CesiumWidget, Color, ColorMaterialProperty, ConstantProperty, Credit, CustomDataSource,
  EllipsoidTerrainProvider, GeoJsonDataSource, HeightReference, ImageryLayer, Ion, JulianDate, KeyboardEventModifier, Math as CesiumMath,
  OpenStreetMapImageryProvider, PinBuilder, PolylineDashMaterialProperty, Rectangle, SceneMode, ScreenSpaceEventType,
  HeadingPitchRange, Matrix4, Transforms, UrlTemplateImageryProvider, VerticalOrigin,
  createOsmBuildingsAsync, createWorldTerrainAsync,
} from 'cesium'
import type { Cesium3DTileset, Entity, MaterialProperty, PolygonHierarchy, ScreenSpaceEventHandler } from 'cesium'
import type { Bounds, LayerStyle, LayerSummary } from '../../../shared/viewer.ts'
import { getLayer } from './api.ts'
import { commentOf, drawComments } from './comment-marks.ts'
import type { CommentMarks } from './comment-marks.ts'
import { startSketching } from './sketch.ts'
import { maximumPicks } from './map-types.ts'
import type { Geometry } from './label-place.ts'
import { addLabels } from './labels.ts'
import { loadMarkers, markerSize } from './markers.ts'
import type { Markers } from './markers.ts'
import type { Basemap, Feature, LayerReport, MapHandle, MapMode, Position } from './map-types.ts'
import { drawRuler } from './ruler.ts'
import { useIonToken } from './ion.ts'
import { simplify } from './simplify.ts'
import { colorizer, drawingOf, drawnWith, hasOthers } from './symbology.ts'
import type { HiddenValues, Properties } from './symbology.ts'
import { t } from './language.ts'

// Cesium comes with a demo token from its own account, which is never used.
Ion.defaultAccessToken = ''

interface Props {
  /** Changing the project or its view restarts the map. Changing the layers does not. */
  slug: string
  initialBounds: Bounds
  /** The first one is drawn on top. */
  layers: readonly LayerSummary[]
  /** Opacities being tried out, by layer. The others use the one in their style. */
  opacities: Readonly<Record<string, number>>
  map: RefObject<MapHandle | null>
  enabled: ReadonlySet<string>
  /** The values turned off in the legend, by layer. */
  hidden: Readonly<Record<string, HiddenValues>>
  /** The layers with their labels turned off. */
  unlabeled: ReadonlySet<string>
  mode: MapMode
  basemap: Basemap
  /** OpenStreetMap buildings, 3D only. */
  buildings: boolean
  selected: Feature | null
  /** Ruler points, or null when not measuring. While measuring, a click adds a point. */
  ruler: readonly Position[] | null
  onRulerPoint: (point: Position) => void
  comments: CommentMarks
  /** Receives the next click, to place a comment. Without it, a click chooses what is under it. */
  onPlace: ((point: Position) => void) | null
  /** Receives each stroke while sketching. Without it, dragging moves the map. */
  onStroke: ((stroke: Position[]) => void) | null
  onPickComment: (id: string) => void
  /** Features under the clicked point, from top to bottom. Empty if there are none. */
  onPick: (features: Feature[]) => void
  onLayerReport: (id: string, report: LayerReport) => void
  onBasemapError: (error: string) => void
  onMapError: (error: string) => void
}

/** `trying`: more changes will follow, and none is saved yet. */
type SetOpacity = (opacity: number, trying: boolean) => void

interface LoadedLayer {
  /** What it was drawn with: see `drawingOf`. */
  style: string
  setOpacity?: SetOpacity
  source?: GeoJsonDataSource
  /** Drawing with the previous style. Removed when the new one is ready. */
  previous?: GeoJsonDataSource
  /** Attributes of each feature, in data order. */
  properties?: readonly Properties[]
  failed?: boolean
}

function goTo(viewer: CesiumWidget, [west, south, east, north]: Bounds) {
  // A point has no extent: leave a minimum margin around it.
  const margin = Math.max((east - west) * 0.15, (north - south) * 0.15, 0.005)
  viewer.camera.setView({ destination: Rectangle.fromDegrees(
    Math.max(west - margin, -180), Math.max(south - margin, -90), Math.min(east + margin, 180), Math.min(north + margin, 90),
  ) })
  viewer.scene.requestRender()
}

/** Ground point at the center of the 3D view. If only sky is visible there, the one under the camera. */
function lookPoint(viewer: CesiumWidget) {
  const { camera, canvas, globe } = viewer.scene
  const middle = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2)
  const ray = camera.getPickRay(middle)
  // The globe sometimes finds no ground although it is in view. The ellipsoid gives almost the same place.
  const ground = (ray && globe.pick(ray, viewer.scene)) ?? camera.pickEllipsoid(middle)
  if (!ground) return { position: camera.positionCartographic, distance: camera.positionCartographic.height }
  return { position: Cartographic.fromCartesian(ground), distance: Cartesian3.distance(camera.positionWC, ground) }
}

/** Camera position for seeing what is at the center from above, at the same distance. */
function above(viewer: CesiumWidget) {
  const { position, distance } = lookPoint(viewer)
  return Cartesian3.fromRadians(position.longitude, position.latitude, distance)
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function topView(viewer: CesiumWidget) {
  viewer.camera.flyTo({ destination: above(viewer), duration: reducedMotion() ? 0 : 0.6 })
  viewer.scene.requestRender()
}

const straightenMs = 600
const fadeMs = 350
/** The longest the previous frame stays while the new map loads. */
const coverMs = 3000

/** Whether the camera already looks straight down with north up, as in 2D. */
function looksDown({ camera }: CesiumWidget) {
  return Math.abs(camera.pitch + CesiumMath.PI_OVER_TWO) < 0.01 && Math.abs(CesiumMath.negativePiToPi(camera.heading)) < 0.01
}

/**
 * Turns the camera until it looks straight down with north up. Returns how to stop it.
 * It turns around the ground at the center: a flight would lose sight of that place halfway.
 */
function straighten(viewer: CesiumWidget, done: () => void) {
  const { scene, camera } = viewer
  const gestures = scene.screenSpaceCameraController
  const { position, distance } = lookPoint(viewer)
  const center = Cartographic.toCartesian(position)
  const eye = camera.positionWC.clone()
  // With only sky at the center, the camera turns where it is.
  const inPlace = Cartesian3.distance(center, eye) < 1
  let { heading, pitch } = camera
  if (!inPlace) {
    // The Earth is curved: the angles are measured at the center, not under the camera.
    const { x, y, z } = Matrix4.multiplyByPoint(
      Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(center), new Matrix4()), eye, new Cartesian3(),
    )
    pitch = -Math.atan2(z, Math.hypot(x, y))
    if (Math.hypot(x, y) > distance * 0.001) heading = Math.atan2(-x, -y)
  }
  heading = CesiumMath.negativePiToPi(heading)
  // Exactly downwards, the camera would have no heading.
  const down = -CesiumMath.PI_OVER_TWO + 0.0001
  const start = performance.now()
  function stop() {
    unsubscribe()
    gestures.enableInputs = true
  }
  gestures.enableInputs = false
  const unsubscribe = scene.preUpdate.addEventListener(() => {
    const time = Math.min((performance.now() - start) / straightenMs, 1)
    const eased = time * time * (3 - 2 * time)
    const turned = { heading: heading * (1 - eased), pitch: Math.max(CesiumMath.lerp(pitch, down, eased), down) }
    if (inPlace) camera.setView({ destination: eye, orientation: { ...turned, roll: 0 } })
    else {
      camera.lookAt(center, new HeadingPitchRange(turned.heading, turned.pitch, distance))
      camera.lookAtTransform(Matrix4.IDENTITY)
    }
    scene.requestRender()
    if (time < 1) return
    stop()
    done()
  })
  scene.requestRender()
  return stop
}

/** Runs `then` right after the next frame is drawn, while the canvas can still be copied. Returns how to cancel it. */
function afterNextFrame(viewer: CesiumWidget, then: () => void) {
  const stop = viewer.scene.postRender.addEventListener(() => {
    stop()
    queueMicrotask(() => { if (!viewer.isDestroyed()) then() })
  })
  viewer.scene.requestRender()
  return stop
}

/**
 * Covers the map with the frame that was just drawn, and fades it out once the new map has loaded.
 * Returns how to fade it out without waiting.
 */
function coverWithLastFrame(viewer: CesiumWidget) {
  const { scene } = viewer
  const { canvas } = scene
  const cover = document.createElement('canvas')
  cover.className = 'map-fade'
  cover.width = canvas.width
  cover.height = canvas.height
  cover.getContext('2d')?.drawImage(canvas, 0, 0)
  canvas.after(cover)

  const start = performance.now()
  let frames = 0
  const unsubscribe = scene.postRender.addEventListener(() => {
    // The first frames after changing are drawn before the tiles are requested.
    if ((++frames > 2 && scene.globe.tilesLoaded) || performance.now() - start > coverMs) uncover()
    else scene.requestRender()
  })
  let covered = true
  function uncover() {
    if (!covered) return
    covered = false
    unsubscribe()
    canvas.removeEventListener('pointerdown', uncover)
    canvas.removeEventListener('wheel', uncover)
    cover.animate({ opacity: [1, 0] }, { duration: fadeMs, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => cover.remove()
  }
  // Moving the map must be seen right away.
  canvas.addEventListener('pointerdown', uncover)
  canvas.addEventListener('wheel', uncover, { passive: true })
  return uncover
}

function zoom(viewer: CesiumWidget, direction: 'in' | 'out') {
  const { camera, mode } = viewer.scene
  const distance = mode === SceneMode.SCENE2D ? camera.getMagnitude() : lookPoint(viewer).distance
  if (direction === 'in') camera.zoomIn(distance / 2)
  else camera.zoomOut(distance)
  viewer.scene.requestRender()
}

function readView(viewer: CesiumWidget): Bounds | null {
  const { camera, canvas, mode } = viewer.scene
  let view: Rectangle | undefined
  if (mode === SceneMode.SCENE2D) {
    // computeViewRectangle gives no result in 2D. Two opposite corners are enough here.
    const corners = [new Cartesian2(0, canvas.clientHeight), new Cartesian2(canvas.clientWidth, 0)]
      .map((corner) => camera.pickEllipsoid(corner))
    if (!corners[0] || !corners[1]) return null
    const [southWest, northEast] = corners.map((corner) => Cartographic.fromCartesian(corner!))
    view = new Rectangle(southWest.longitude, southWest.latitude, northEast.longitude, northEast.latitude)
  } else {
    // With a tilted camera, the visible area reaches almost to the horizon. Measure the same place seen from above.
    const destination = camera.position.clone()
    const orientation = { direction: camera.direction.clone(), up: camera.up.clone() }
    camera.setView({ destination: above(viewer) })
    view = camera.computeViewRectangle()
    camera.setView({ destination, orientation })
  }
  if (!view) return null
  const [west, south, east, north] = [view.west, view.south, view.east, view.north]
    .map((value) => Number(CesiumMath.toDegrees(value).toFixed(6)))
  return west < east && south < north ? [west, south, east, north] : null
}

const now = JulianDate.now()
const outlineSuffix = 'c'
/** From this many vertices up, the layer outline is simplified. The fill and the data do not change. */
const heavyOutline = 50_000
const outlineToleranceMeters = 2
const constant = (value: unknown) => new ConstantProperty(value)

/** Multi-part features produce one entity per part: 7, 7_2, 7_3… */
const featureIndex = (entity: Entity) => Number.parseInt(entity.id, 10)

/** Paints each feature in its color and places it on the ground. */
function styleSource(
  source: GeoJsonDataSource, style: LayerStyle, properties: readonly Properties[],
  markers: Markers | undefined,
) {
  const colorOf = colorizer(style)
  const pins = new PinBuilder()
  const styles = new Map<string, { fill: ColorMaterialProperty; line: MaterialProperty; marker: ConstantProperty }>()
  function styleOf(css: string) {
    let entry = styles.get(css)
    if (!entry) {
      const color = Color.fromCssColorString(css)
      entry = {
        fill: new ColorMaterialProperty(color.withAlpha(style.fillOpacity)),
        line: style.outline === 'dashed' ? new PolylineDashMaterialProperty({ color, dashLength: 12 }) : new ColorMaterialProperty(color),
        marker: constant(markers ? markers.draw(css) : pins.fromColor(color, 28)),
      }
      styles.set(css, entry)
    }
    return entry
  }

  const entities = [...source.entities.values]
  const positionsOf = (entity: Entity): Cartesian3[] => entity.polygon?.hierarchy?.getValue(now)?.positions ?? []
  const heavy = style.outline !== 'none' && entities.reduce((total, entity) => total + positionsOf(entity).length, 0) > heavyOutline

  for (const entity of entities) {
    const { fill, line, marker } = styleOf(colorOf(properties[featureIndex(entity)]))
    if (entity.billboard) {
      entity.billboard.image = marker
      if (markers) {
        entity.billboard.width = entity.billboard.height = constant(markers.size)
        entity.billboard.verticalOrigin = constant(VerticalOrigin.CENTER)
      }
      entity.billboard.heightReference = constant(HeightReference.CLAMP_TO_GROUND)
    }
    if (entity.polyline) entity.polyline.material = line
    if (!entity.polygon) continue
    entity.polygon.material = fill
    // Cesium does not draw the outline of a polygon clamped to the ground: it is added as a line.
    entity.polygon.outline = constant(false)
    const positions = positionsOf(entity)
    if (style.outline === 'none' || !positions.length) continue
    const ring = [...positions, positions[0]]
    source.entities.add({
      id: `${entity.id}${outlineSuffix}`,
      polyline: {
        positions: heavy ? simplify(ring, outlineToleranceMeters) : ring,
        clampToGround: true, width: 2, material: line,
      },
    })
  }
}

/** Prepares how to change the opacity of the areas of a layer, once they have their colors. */
function opacitySetter(source: GeoJsonDataSource, initial: number): SetOpacity {
  const fills = new Set(source.entities.values.flatMap(({ polygon }) => polygon?.material instanceof ColorMaterialProperty ? [polygon.material] : []))
  const colors = [...fills].map((fill) => ({ fill, color: fill.color?.getValue(now) as Color }))
  let shown = initial
  let live = false
  return (opacity, trying) => {
    const same = opacity === shown
    shown = opacity
    if (live ? trying : same && !trying) return
    live = trying
    // Cesium builds the areas again when a constant color changes. While trying opacities out it is not constant:
    // the change is immediate, but every frame reads the color of each area.
    for (const { fill, color } of colors) {
      fill.color = live ? new CallbackProperty((_time, result) => color.withAlpha(shown, result), false) : constant(color.withAlpha(shown))
    }
  }
}

/** Ground position under a point on the screen. */
function groundAt(viewer: CesiumWidget, position: Cartesian2): Position | null {
  const { camera, globe, mode } = viewer.scene
  const ray = mode === SceneMode.SCENE2D ? undefined : camera.getPickRay(position)
  const ground = ray ? globe.pick(ray, viewer.scene) : camera.pickEllipsoid(position)
  if (!ground) return null
  const { longitude, latitude } = Cartographic.fromCartesian(ground)
  return [CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude)]
}

function boundsOf(source: GeoJsonDataSource | undefined, index: number): Bounds | null {
  const positions = (source?.entities.values ?? []).filter((entity) => featureIndex(entity) === index).flatMap((entity): Cartesian3[] => {
    const point = entity.billboard && entity.position?.getValue(now)
    return point ? [point] : entity.polyline?.positions?.getValue(now) ?? entity.polygon?.hierarchy?.getValue(now)?.positions ?? []
  })
  if (!positions.length) return null
  const { west, south, east, north } = Rectangle.fromCartesianArray(positions)
  return [west, south, east, north].map(CesiumMath.toDegrees) as Bounds
}

const ringsOf = ({ positions, holes }: PolygonHierarchy): Cartesian3[][] => [positions, ...holes.flatMap(ringsOf)]

/** Draws the chosen feature in white, above every layer. */
function highlight(target: CustomDataSource, source: GeoJsonDataSource | undefined, index: number) {
  const { entities } = target
  entities.suspendEvents()
  entities.removeAll()
  const line = (positions: Cartesian3[], width: number) =>
    entities.add({ polyline: { positions, clampToGround: true, width, material: Color.WHITE } })
  for (const entity of source?.entities.values ?? []) {
    if (featureIndex(entity) !== index || entity.id.endsWith(outlineSuffix)) continue
    const hierarchy: PolygonHierarchy | undefined = entity.polygon?.hierarchy?.getValue(now)
    for (const ring of hierarchy ? ringsOf(hierarchy) : []) if (ring.length) line([...ring, ring[0]], 4)
    const positions: Cartesian3[] | undefined = entity.polyline?.positions?.getValue(now)
    if (positions) line(positions, 5)
    if (entity.billboard?.verticalOrigin?.getValue(now) === VerticalOrigin.CENTER) {
      entities.add({
        position: entity.position,
        point: {
          pixelSize: entity.billboard.width?.getValue(now) ?? markerSize, color: Color.TRANSPARENT, outlineColor: Color.WHITE, outlineWidth: 6,
          heightReference: HeightReference.CLAMP_TO_GROUND,
        },
      })
    } else if (entity.billboard) {
      entities.add({
        position: entity.position,
        billboard: {
          image: new PinBuilder().fromColor(Color.WHITE, 42), verticalOrigin: VerticalOrigin.BOTTOM,
          heightReference: HeightReference.CLAMP_TO_GROUND,
        },
      })
    }
  }
  entities.resumeEvents()
}

/**
 * Cesium prepares the marker images after the first frame. Since the map is only drawn
 * on request, without these frames a marker would not appear until the camera moved.
 */
function renderUntilSettled(viewer: CesiumWidget) {
  let frames = 10
  const unsubscribe = viewer.scene.postRender.addEventListener(() => {
    if (--frames > 0) viewer.scene.requestRender()
    else unsubscribe()
  })
  viewer.scene.requestRender()
}

function waitForFrame(viewer: CesiumWidget, signal: AbortSignal): Promise<void> {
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
      reject(new Error(t('Cesium did not finish drawing the layer.')))
    }, 20_000)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else viewer.scene.requestRender()
  })
}

export default function MapView({
  slug, initialBounds, layers, opacities, map, enabled, hidden, unlabeled, mode, basemap, buildings, selected, ruler, onRulerPoint, comments, onPlace, onStroke, onPickComment, onPick, onLayerReport, onBasemapError, onMapError,
}: Props) {
  const ionToken = useIonToken()
  const host = useRef<HTMLDivElement>(null)
  const activeViewer = useRef<CesiumWidget | null>(null)
  const loaded = useRef(new Map<string, LoadedLayer>())
  const current = useRef({ layers, enabled })
  const trying = useRef(opacities)
  const turnedOff = useRef(hidden)
  const withoutLabels = useRef(unlabeled)
  const pending = useRef<AbortController | null>(null)
  const selection = useRef<CustomDataSource | null>(null)
  const rulerMarks = useRef<CustomDataSource | null>(null)
  const commentMarks = useRef<CustomDataSource | null>(null)
  const pick = useRef(onPick)
  const pickComment = useRef(onPickComment)
  const sketching = useRef(false)
  const addPoint = useRef<((point: Position) => void) | null>(null)
  /** Ends at once the change between 2D and 3D in progress. */
  const finishChange = useRef<(() => void) | null>(null)
  /** The one the scene is in. It changes after `mode`, once the camera has straightened. */
  const [sceneMode, setSceneMode] = useState<MapMode>('2D')
  useEffect(() => {
    pick.current = onPick
    pickComment.current = onPickComment
    addPoint.current = ruler ? onRulerPoint : onPlace
  }, [onPick, onPickComment, ruler, onRulerPoint, onPlace])

  useEffect(() => {
    const container = document.createElement('div')
    container.className = 'map-canvas'
    host.current?.append(container)
    const abort = new AbortController()
    const entries = loaded.current
    let viewer: CesiumWidget
    try {
      // Viewer adds controls that are not used and a library that the content security policy (CSP) blocks.
      viewer = new CesiumWidget(container, {
        baseLayer: false, terrainProvider: new EllipsoidTerrainProvider(),
        sceneMode: SceneMode.SCENE2D, requestRenderMode: true, maximumRenderTimeChange: Infinity,
      })
      viewer.camera.setView({ destination: Rectangle.fromDegrees(...initialBounds) })
      // What shows through the basemap. Cesium's own color is blue.
      viewer.scene.globe.baseColor = Color.WHITE
    } catch (error) {
      console.error(error)
      onMapError(t('The map could not start. Check that WebGL is available.'))
      container.remove()
      return
    }
    // The same gestures as arcgis_qOLS: in 3D, the right button or Ctrl + drag tilts and rotates.
    const gestures = viewer.scene.screenSpaceCameraController
    gestures.tiltEventTypes = [
      CameraEventType.RIGHT_DRAG, CameraEventType.MIDDLE_DRAG, CameraEventType.PINCH,
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.CTRL },
    ]
    gestures.zoomEventTypes = [CameraEventType.WHEEL, CameraEventType.PINCH]
    pending.current = abort
    activeViewer.current = viewer
    const marks = new CustomDataSource('Selection')
    selection.current = marks
    void viewer.dataSources.add(marks)
    const notes = new CustomDataSource('Comments')
    commentMarks.current = notes
    void viewer.dataSources.add(notes)
    const measures = new CustomDataSource('Ruler')
    rulerMarks.current = measures
    void viewer.dataSources.add(measures)
    // Cesium's double click makes the camera track the entity.
    viewer.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK)
    viewer.screenSpaceEventHandler.setInputAction(({ position }: ScreenSpaceEventHandler.PositionedEvent) => {
      if (sketching.current) return
      if (addPoint.current) {
        const point = groundAt(viewer, position)
        if (point) addPoint.current(point)
        return
      }
      const places = new Map(current.current.layers.map(({ id }, place) => [id, place]))
      const features = new Map<string, { feature: Feature; place: number }>()
      for (const { id: entity } of viewer.scene.drillPick(position, maximumPicks * 2, 5, 5) as { id?: Entity }[]) {
        const comment = entity?.entityCollection === notes.entities ? commentOf(entity) : null
        if (comment) {
          pickComment.current(comment)
          return
        }
        for (const [layerId, { source, previous, properties }] of entries) {
          if (!entity?.entityCollection || !properties) continue
          if (entity.entityCollection !== source?.entities && entity.entityCollection !== previous?.entities) continue
          const index = featureIndex(entity)
          // Markers and labels are drawn over areas, whatever the order of their layers.
          const place = (places.get(layerId) ?? 0) + (entity.billboard || entity.label ? 0 : places.size)
          features.set(`${index}:${layerId}`, { feature: { layerId, index, properties: properties[index] }, place })
        }
      }
      pick.current([...features.values()].sort((a, b) => a.place - b.place).slice(0, maximumPicks).map(({ feature }) => feature))
    }, ScreenSpaceEventType.LEFT_CLICK)
    const handle: MapHandle = {
      readView: () => readView(viewer),
      // If the map is still changing between 2D and 3D, it finishes first, so that the order is not undone.
      goTo: (bounds) => {
        finishChange.current?.()
        goTo(viewer, bounds)
      },
      show: (bounds) => {
        finishChange.current?.()
        viewer.camera.setView({ destination: Rectangle.fromDegrees(...bounds) })
        viewer.scene.requestRender()
      },
      zoom: (direction) => {
        finishChange.current?.()
        zoom(viewer, direction)
      },
      topView: () => topView(viewer),
      center: () => {
        const { camera, canvas } = viewer.scene
        const { longitude, latitude } = camera.positionCartographic
        // If only sky is visible there, the place under the camera.
        return groundAt(viewer, new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2)) ?? [CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude)]
      },
      propertiesOf: (layerId) => entries.get(layerId)?.source ? entries.get(layerId)?.properties ?? [] : [],
      goToFeature: ({ layerId, index }) => {
        const bounds = boundsOf(entries.get(layerId)?.source, index)
        if (!bounds) return
        finishChange.current?.()
        goTo(viewer, bounds)
      },
    }
    map.current = handle
    return () => {
      if (map.current === handle) map.current = null
      abort.abort()
      entries.clear()
      activeViewer.current = null
      selection.current = null
      rulerMarks.current = null
      commentMarks.current = null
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

    // Cesium's own animation goes through a view of the whole planet, so it is not used.
    let changed = false
    let view: Bounds | null = null
    function change() {
      if (!viewer) return
      changed = true
      const bounds = Rectangle.fromDegrees(...(view ?? readView(viewer) ?? initialBounds))
      if (target === SceneMode.SCENE2D) viewer.scene.morphTo2D(0)
      else viewer.scene.morphTo3D(0)
      viewer.camera.setView({ destination: bounds })
      viewer.scene.requestRender()
      setSceneMode(mode)
    }
    if (reducedMotion()) {
      change()
      return
    }

    /** Stops the step in progress. */
    let stop: () => void
    const fade = () => {
      stop = afterNextFrame(viewer, () => {
        stop = coverWithLastFrame(viewer)
        change()
      })
    }
    if (target === SceneMode.SCENE2D && !looksDown(viewer)) {
      view = readView(viewer)
      stop = straighten(viewer, fade)
    } else fade()
    finishChange.current = () => {
      stop()
      if (!changed) change()
    }
    return () => {
      finishChange.current = null
      stop()
    }
  }, [mode, slug, initialBounds])

  // Terrain only shows in 3D. It is removed in 2D so that it is not downloaded.
  // It follows the scene, not the button: otherwise the ground would drop while the camera straightens.
  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer || !ionToken || sceneMode !== '3D') return
    let active = true
    Ion.defaultAccessToken = ionToken
    createWorldTerrainAsync().then((terrain) => {
      if (!active || viewer.isDestroyed()) return
      viewer.terrainProvider = terrain
      renderUntilSettled(viewer)
    }, (error) => {
      console.error(error)
      if (active) onBasemapError(t('Terrain could not be loaded. The 3D map is shown flat.'))
    })
    return () => {
      active = false
      if (viewer.isDestroyed()) return
      viewer.terrainProvider = new EllipsoidTerrainProvider()
      viewer.scene.requestRender()
    }
  }, [ionToken, sceneMode, slug, initialBounds, onBasemapError])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer || !ionToken || sceneMode !== '3D' || !buildings) return
    let active = true
    let tileset: Cesium3DTileset | undefined
    Ion.defaultAccessToken = ionToken
    createOsmBuildingsAsync().then((next) => {
      if (!active || viewer.isDestroyed()) {
        next.destroy()
        return
      }
      tileset = viewer.scene.primitives.add(next)
      viewer.scene.requestRender()
    }, (error) => {
      console.error(error)
      if (active) onBasemapError(t('3D buildings could not be loaded.'))
    })
    return () => {
      active = false
      if (viewer.isDestroyed()) return
      if (tileset) viewer.scene.primitives.remove(tileset)
      viewer.scene.requestRender()
    }
  }, [ionToken, buildings, sceneMode, slug, initialBounds, onBasemapError])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer) return
    onBasemapError('')
    const provider = basemap.name === 'streets'
      ? new OpenStreetMapImageryProvider({
        url: 'https://tile.openstreetmap.org/',
        // OpenStreetMap requires its credit to be visible on the map.
        credit: new Credit('<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>', true),
      })
      : new UrlTemplateImageryProvider({
        url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
        maximumLevel: 15,
        credit: 'Sentinel-2 cloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
      })
    const unsubscribe = provider.errorEvent.addEventListener(() => {
      onBasemapError(t('Some basemap tiles did not load. The project layers are still available.'))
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
  }, [basemap.name, slug, initialBounds, onBasemapError])

  // Every basemap starts opaque, so this also runs when it changes.
  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer) return
    viewer.imageryLayers.get(0).alpha = basemap.opacity
    viewer.scene.requestRender()
  }, [basemap, slug, initialBounds])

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

    /** Leaves the first layer of the list on top. */
    function sort() {
      for (const { id } of [...current.current.layers].reverse()) {
        const entry = entries.get(id)
        for (const source of [entry?.previous, entry?.source]) {
          if (source && dataSources.contains(source)) dataSources.raiseToTop(source)
        }
      }
      for (const marks of [selection.current, commentMarks.current, rulerMarks.current]) if (marks && dataSources.contains(marks)) dataSources.raiseToTop(marks)
    }

    const ids = new Set(layers.map(({ id }) => id))
    for (const [id, entry] of entries) {
      if (ids.has(id)) continue
      entries.delete(id)
      discard(entry)
    }

    for (const layer of layers) {
      const visible = enabled.has(layer.id)
      const style = drawingOf(layer.style)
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
      const entry: LoadedLayer = { style, previous: existing?.source ?? existing?.previous, properties: existing?.properties }
      entries.set(layer.id, entry)
      onLayerReport(layer.id, { state: 'loading' })
      void loadLayer(layer, entry)
    }
    sort()
    renderUntilSettled(viewer)

    async function loadLayer(layer: LayerSummary, entry: LoadedLayer) {
      if (!viewer || !signal) return
      // The layer may have been deleted or restyled while it was downloading.
      const stale = () => signal.aborted || entries.get(layer.id) !== entry
      const start = performance.now()
      try {
        const res = await getLayer(slug, layer.id, signal)
        const bytes = await res.arrayBuffer()
        const downloadMs = performance.now() - start
        const data: { features: { geometry: Geometry | null; properties: Properties | null }[] } =
          JSON.parse(new TextDecoder().decode(bytes))
        const properties = data.features.map((feature) => feature.properties ?? {})
        // The id links each entity to its attributes. Cesium does not receive them: it would use some, such as "fill", to change the style.
        const source = await GeoJsonDataSource.load({
          type: 'FeatureCollection',
          features: data.features.map(({ geometry }, index) => ({ type: 'Feature', id: `${index}`, geometry, properties: {} })),
        }, { clampToGround: true, strokeWidth: 1.5 })
        const markers = await loadMarkers(slug, layer.style)
        if (stale()) return
        styleSource(source, layer.style, properties, markers)
        if (layer.style.label) {
          // Pins stand on their point. The other markers are centered on it.
          addLabels(source, data.features.map(({ geometry }) => geometry), properties, layer.style.label, markers ? markers.size / 2 : 0)
        }
        entry.properties = properties
        entry.source = source
        source.show = current.current.enabled.has(layer.id)
        entry.setOpacity = opacitySetter(source, layer.style.fillOpacity)
        showOpacity(layer.id)
        showFeatures(layer.id)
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
        renderUntilSettled(viewer)
        onLayerReport(layer.id, {
          state: 'ready', bytes: bytes.byteLength, downloadMs, renderMs: performance.now() - start,
          hasOthers: hasOthers(layer.style, properties),
        })
      } catch (error) {
        if (stale()) return
        discard(entry)
        entry.failed = true
        onLayerReport(layer.id, {
          state: 'error', message: error instanceof Error ? error.message : t('The layer could not be loaded.'),
        })
        scene.requestRender()
      }
    }
  }, [slug, initialBounds, layers, enabled, onLayerReport])

  /** The opacity being tried out or, without one, the saved one: it may have changed since the layer started loading. */
  function showOpacity(id: string) {
    const saved = current.current.layers.find((layer) => layer.id === id)?.style.fillOpacity
    const tried = trying.current[id]
    if (saved !== undefined) loaded.current.get(id)?.setOpacity?.(tried ?? saved, tried !== undefined)
  }

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer) return
    trying.current = opacities
    for (const { id } of layers) showOpacity(id)
    renderUntilSettled(viewer)
  }, [layers, opacities])

  /** Hides what is turned off: the features of a value, with their outlines and labels, or the labels of the layer. */
  function showFeatures(id: string) {
    const style = current.current.layers.find((layer) => layer.id === id)?.style
    const { source, previous, properties } = loaded.current.get(id) ?? {}
    if (!style || !properties) return
    const drawn = drawnWith(style, turnedOff.current[id])
    const labels = !withoutLabels.current.has(id)
    for (const entities of [source?.entities, previous?.entities]) {
      if (!entities) continue
      // Cesium hears about them all at once.
      entities.suspendEvents()
      for (const entity of entities.values) entity.show = drawn(properties[featureIndex(entity)]) && (labels || !entity.label)
      entities.resumeEvents()
    }
  }

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer) return
    turnedOff.current = hidden
    withoutLabels.current = unlabeled
    for (const id of loaded.current.keys()) showFeatures(id)
    renderUntilSettled(viewer)
  }, [hidden, unlabeled])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer || !selection.current) return
    const entry = selected ? loaded.current.get(selected.layerId) : undefined
    highlight(selection.current, entry?.source ?? entry?.previous, selected?.index ?? -1)
    renderUntilSettled(viewer)
  }, [selected, slug, initialBounds])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer || !rulerMarks.current) return
    drawRuler(rulerMarks.current, ruler ?? [])
    renderUntilSettled(viewer)
  }, [ruler, slug, initialBounds])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer || !commentMarks.current) return
    drawComments(commentMarks.current, comments)
    renderUntilSettled(viewer)
  }, [comments, slug, initialBounds])

  useEffect(() => {
    const viewer = activeViewer.current
    if (!viewer || !onStroke) return
    sketching.current = true
    const stop = startSketching(viewer, (x, y) => groundAt(viewer, new Cartesian2(x, y)), onStroke)
    return () => {
      sketching.current = false
      if (!viewer.isDestroyed()) stop()
    }
  }, [onStroke, slug, initialBounds])

  const placing = ruler !== null || onPlace !== null || onStroke !== null
  useEffect(() => {
    const viewer = activeViewer.current
    if (viewer) viewer.canvas.style.cursor = placing ? 'crosshair' : ''
  }, [placing, slug, initialBounds])

  return <div ref={host} className="map-host" aria-label={t('Project map')} />
}
