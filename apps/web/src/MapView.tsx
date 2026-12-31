import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import {
  CallbackProperty, CameraEventType, Cartesian2, Cartesian3, Cartographic, CesiumWidget, Color, ColorMaterialProperty, ConstantProperty, Credit, CustomDataSource,
  EllipsoidTerrainProvider, GeoJsonDataSource, HeightReference, ImageryLayer, Ion, JulianDate, KeyboardEventModifier, Math as CesiumMath,
  OpenStreetMapImageryProvider, PinBuilder, PolylineDashMaterialProperty, Rectangle, SceneMode, ScreenSpaceEventType, SceneTransforms,
  HeadingPitchRange, Matrix4, Transforms, UrlTemplateImageryProvider, VerticalOrigin,
  createOsmBuildingsAsync, createWorldTerrainAsync,
} from 'cesium'
import type { Cesium3DTileset, Entity, ImageryProvider, MaterialProperty, PolygonHierarchy, ScreenSpaceEventHandler } from 'cesium'
import { lineWidth } from '../../../shared/viewer.ts'
import type { BasemapName, Bounds, LayerStyle, LayerSummary } from '../../../shared/viewer.ts'
import { getLayer } from './api.ts'
import { commentOf, drawComments } from './comment-marks.ts'
import type { CommentMarks } from './comment-marks.ts'
import { startSketching } from './sketch.ts'
import { maximumPicks } from './map-types.ts'
import type { Geometry } from './label-place.ts'
import { addLabels } from './labels.ts'
import { FlatColor } from './flat-color.ts'
import { loadMarkers, markerSize } from './markers.ts'
import type { Markers } from './markers.ts'
import { iconChooser } from './layer-icon.ts'
import type { Basemap, Feature, LayerReport, MapHandle, MapMode, Position } from './map-types.ts'
import { drawRuler } from './ruler.ts'
import { followTerrain, lookPoint } from './ground.ts'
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
  selectionColor: string
  /** Ruler points, or null when not measuring. While measuring, a click adds a point. */
  ruler: readonly Position[] | null
  onRulerPoint: (point: Position) => void
  comments: CommentMarks
  /** Receives the next click, to place a comment. Without it, a click chooses what is under it. */
  onPlace: ((point: Position) => void) | null
  /** Receives each stroke while sketching. Without it, dragging moves the map. */
  onStroke: ((stroke: Position[]) => void) | null
  onPickComment: (id: string) => void
  /** Features under the clicked point, from top to bottom, and where it is. Empty if there are none. */
  onPick: (features: Feature[], at?: Position) => void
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

function goTo(viewer: CesiumWidget, [west, south, east, north]: Bounds, covered = 0) {
  // A point has no extent: leave a minimum margin around it.
  const margin = Math.max((east - west) * 0.15, (north - south) * 0.15, 0.005)
  const below = (north - south + 2 * margin) * covered / (1 - covered)
  viewer.camera.setView({ destination: Rectangle.fromDegrees(
    Math.max(west - margin, -180), Math.max(south - margin - below, -90), Math.min(east + margin, 180), Math.min(north + margin, 90),
  ) })
  viewer.scene.requestRender()
}

/** Camera position for seeing what is at the center from above, at the same distance. */
function above(viewer: CesiumWidget) {
  const { position, distance } = lookPoint(viewer.scene)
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
  const { position, distance } = lookPoint(viewer.scene)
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
  const distance = mode === SceneMode.SCENE2D ? camera.getMagnitude() : lookPoint(viewer.scene).distance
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

/** The border of an area. It starts halfway along a side, so that all its corners are joined. */
function borderOf(positions: readonly Cartesian3[]): Cartesian3[] {
  const [first, second = first] = positions
  const start = Cartesian3.midpoint(first, second, new Cartesian3())
  return [start, ...positions.slice(1), first, start]
}

/** Paints each feature in its color, with its icon, and places it on the ground. */
function styleSource(
  source: GeoJsonDataSource, style: LayerStyle, properties: readonly Properties[],
  markers: ReadonlyMap<LayerStyle['icon'], Markers>,
) {
  const colorOf = colorizer(style)
  const iconOf = iconChooser(style)
  const pins = new PinBuilder()
  // Wider lines need longer dashes to look dashed.
  const dashLength = Math.max(12, (style.lineWidth ?? 0) * 4)
  const styles = new Map<string, { fill: ColorMaterialProperty; flat: FlatColor; line: MaterialProperty }>()
  function styleOf(css: string) {
    let entry = styles.get(css)
    if (!entry) {
      const color = Color.fromCssColorString(css)
      const fill = new ColorMaterialProperty(color.withAlpha(style.fillOpacity))
      entry = {
        fill, flat: new FlatColor(fill),
        line: style.outline === 'dashed' ? new PolylineDashMaterialProperty({ color, dashLength }) : new ColorMaterialProperty(color),
      }
      styles.set(css, entry)
    }
    return entry
  }
  const images = new Map<string, ConstantProperty>()
  function imageOf(css: string, icon: LayerStyle['icon']) {
    const key = `${css} ${icon}`
    let image = images.get(key)
    if (!image) {
      image = constant(markers.get(icon)?.draw(css) ?? pins.fromColor(Color.fromCssColorString(css), 28))
      images.set(key, image)
    }
    return image
  }

  const entities = [...source.entities.values]
  const positionsOf = (entity: Entity): Cartesian3[] => entity.polygon?.hierarchy?.getValue(now)?.positions ?? []
  const heavy = style.outline !== 'none' && entities.reduce((total, entity) => total + positionsOf(entity).length, 0) > heavyOutline

  for (const entity of entities) {
    const feature = properties[featureIndex(entity)]
    const { fill, flat, line } = styleOf(colorOf(feature))
    if (entity.billboard) {
      const icon = iconOf(feature)
      const size = markers.get(icon)?.size
      entity.billboard.image = imageOf(colorOf(feature), icon)
      if (size) {
        entity.billboard.width = entity.billboard.height = constant(size)
        entity.billboard.verticalOrigin = constant(VerticalOrigin.CENTER)
      }
      entity.billboard.heightReference = constant(HeightReference.CLAMP_TO_GROUND)
    }
    if (entity.polyline) {
      entity.polyline.material = line
      entity.polyline.width = constant(style.lineWidth ?? lineWidth.line)
    }
    if (!entity.polygon) continue
    // With heights in the file, the area is not on the ground, and Cesium would shade it.
    entity.polygon.material = entity.polygon.perPositionHeight ? flat : fill
    // Cesium does not draw the outline of a polygon clamped to the ground: it is added as a line.
    entity.polygon.outline = constant(false)
    const positions = positionsOf(entity)
    if (style.outline === 'none' || !positions.length) continue
    const ring = borderOf(positions)
    source.entities.add({
      id: `${entity.id}${outlineSuffix}`,
      polyline: {
        positions: heavy ? simplify(ring, outlineToleranceMeters) : ring,
        clampToGround: true, width: style.lineWidth ?? lineWidth.outline, material: line,
      },
    })
  }
}

/** Prepares how to change the opacity of the areas of a layer, once they have their colors. */
function opacitySetter(source: GeoJsonDataSource, initial: number): SetOpacity {
  const fills = new Set(source.entities.values.flatMap(({ polygon }) => {
    const fill = polygon?.material instanceof FlatColor ? polygon.material.fill : polygon?.material
    return fill instanceof ColorMaterialProperty ? [fill] : []
  }))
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

/** Draws the chosen feature in the selection color, above every layer. */
function highlight(target: CustomDataSource, source: GeoJsonDataSource | undefined, index: number, css: string) {
  const { entities } = target
  const color = Color.fromCssColorString(css)
  entities.suspendEvents()
  entities.removeAll()
  const line = (positions: Cartesian3[], width: number) =>
    entities.add({ polyline: { positions, clampToGround: true, width, material: color } })
  for (const entity of source?.entities.values ?? []) {
    if (featureIndex(entity) !== index || entity.id.endsWith(outlineSuffix)) continue
    const hierarchy: PolygonHierarchy | undefined = entity.polygon?.hierarchy?.getValue(now)
    // Wider than what it marks, however thick that is.
    const widthOf = (drawn: Entity | undefined): number => drawn?.polyline?.width?.getValue(now) ?? 0
    const border = Math.max(4, widthOf(source?.entities.getById(`${entity.id}${outlineSuffix}`)) + 2)
    // An area with heights is drawn in the air, where Cesium shades it: it only gets its border.
    if (hierarchy && !entity.polygon?.perPositionHeight?.getValue(now)) entities.add({ polygon: { hierarchy, material: color.withAlpha(0.2) } })
    for (const ring of hierarchy ? ringsOf(hierarchy) : []) if (ring.length) line(borderOf(ring), border)
    const positions: Cartesian3[] | undefined = entity.polyline?.positions?.getValue(now)
    if (positions) line(positions, Math.max(5, widthOf(entity) + 3))
    if (entity.billboard?.verticalOrigin?.getValue(now) === VerticalOrigin.CENTER) {
      entities.add({
        position: entity.position,
        point: {
          pixelSize: entity.billboard.width?.getValue(now) ?? markerSize, color: Color.TRANSPARENT, outlineColor: color, outlineWidth: 6,
          heightReference: HeightReference.CLAMP_TO_GROUND,
        },
      })
    } else if (entity.billboard) {
      entities.add({
        position: entity.position,
        billboard: {
          image: new PinBuilder().fromColor(color, 42), verticalOrigin: VerticalOrigin.BOTTOM,
          heightReference: HeightReference.CLAMP_TO_GROUND,
        },
      })
    }
  }
  entities.resumeEvents()
}

async function providerOf(name: Exclude<BasemapName, 'none'>): Promise<ImageryProvider & { destroy?: () => void }> {
  if (name === 'streets') {
    return new OpenStreetMapImageryProvider({
      url: 'https://tile.openstreetmap.org/',
      // OpenStreetMap requires its credit to be visible on the map.
      credit: new Credit('<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>', true),
    })
  }
  if (name === 'satellite') {
    return new UrlTemplateImageryProvider({
      url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
      maximumLevel: 15,
      credit: 'Sentinel-2 cloudless by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
    })
  }
  const { openFreeMap } = await import('./openfreemap.ts')
  return openFreeMap(name)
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
  slug, initialBounds, layers, opacities, map, enabled, hidden, unlabeled, mode, basemap, buildings, selected, selectionColor, ruler, onRulerPoint, comments, onPlace, onStroke, onPickComment, onPick, onLayerReport, onBasemapError, onMapError,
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
      // From far away, Cesium draws the 2D map in slices of this depth, and the last two overlap: an area in both
      // gets its color twice. With one slice deeper than any view, that cannot happen.
      viewer.scene.nearToFarDistance2D = 1e8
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
      pick.current([...features.values()].sort((a, b) => a.place - b.place).slice(0, maximumPicks).map(({ feature }) => feature), groundAt(viewer, position) ?? undefined)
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
      goToFeature: ({ layerId, index }, covered) => {
        const bounds = boundsOf(entries.get(layerId)?.source, index)
        if (!bounds) return
        finishChange.current?.()
        goTo(viewer, bounds, covered)
      },
      follow: ({ layerId, index }, place, onMove) => {
        const bounds = place ? null : boundsOf(entries.get(layerId)?.source, index)
        const [longitude, latitude] = place ?? (bounds ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : [])
        if (longitude === undefined || latitude === undefined) return () => {}
        const { scene } = viewer
        const ground = Cartographic.fromDegrees(longitude, latitude)
        function tell() {
          ground.height = scene.mode === SceneMode.SCENE3D ? scene.globe.getHeight(ground) ?? ground.height : 0
          const point = SceneTransforms.worldToWindowCoordinates(scene, Cartographic.toCartesian(ground))
          if (point) onMove(point)
        }
        tell()
        return scene.postRender.addEventListener(tell)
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
    let stopFollowing: (() => void) | undefined
    Ion.defaultAccessToken = ionToken
    createWorldTerrainAsync().then((terrain) => {
      if (!active || viewer.isDestroyed()) return
      viewer.terrainProvider = terrain
      stopFollowing = followTerrain(viewer.scene)
      renderUntilSettled(viewer)
    }, (error) => {
      console.error(error)
      if (active) onBasemapError(t('Terrain could not be loaded. The 3D map is shown flat.'))
    })
    return () => {
      active = false
      if (viewer.isDestroyed()) return
      stopFollowing?.()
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
    if (basemap.name === 'none') return
    let active = true
    let openFreeMap: { destroy: () => void } | undefined
    const failed = () => {
      if (active) onBasemapError(t('Some basemap tiles did not load. The project layers are still available.'))
    }
    const imagery = ImageryLayer.fromProviderAsync(providerOf(basemap.name).then((provider) => {
      if (provider.destroy) openFreeMap = provider as { destroy: () => void }
      if (!active) openFreeMap?.destroy()
      else viewer.scene.requestRender()
      provider.errorEvent.addEventListener(failed)
      return provider
    }))
    imagery.errorEvent.addEventListener(failed)
    viewer.imageryLayers.add(imagery)
    // Cesium asks for a frame when a request of its own ends, and the tiles of OpenFreeMap are not one.
    const unsubscribe = viewer.scene.postRender.addEventListener(() => {
      if (openFreeMap && !viewer.scene.globe.tilesLoaded) viewer.scene.requestRender()
    })
    viewer.scene.requestRender()
    return () => {
      active = false
      unsubscribe()
      openFreeMap?.destroy()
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
    viewer.scene.globe.baseColor = basemap.name === 'none' ? Color.fromCssColorString(basemap.color) : Color.WHITE
    if (viewer.imageryLayers.length) viewer.imageryLayers.get(0).alpha = basemap.opacity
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
        }, { clampToGround: true })
        const markers = await loadMarkers(slug, layer.style)
        if (stale()) return
        styleSource(source, layer.style, properties, markers)
        if (layer.style.label) {
          // Pins stand on their point. The other markers are centered on it.
          const iconOf = iconChooser(layer.style)
          addLabels(source, data.features.map(({ geometry }) => geometry), properties, layer.style.label,
            (feature) => (markers.get(iconOf(feature))?.size ?? 0) / 2)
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
    highlight(selection.current, entry?.source ?? entry?.previous, selected?.index ?? -1, selectionColor)
    renderUntilSettled(viewer)
  }, [selected, selectionColor, slug, initialBounds])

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
