import type { CesiumWidget } from 'cesium'
import type { Position } from '../../../shared/viewer.ts'
import { simplify } from './simplify.ts'

const svg = 'http://www.w3.org/2000/svg'
/** The points of a stroke can stray this much from the hand, in pixels. */
const tolerance = 1
/** The drawing on the map takes a moment to appear. Until then, the stroke of the hand stays. */
const handoverMs = 400

/**
 * Draws with the main button or one finger instead of moving the map. The wheel, two fingers and the right button
 * still zoom and tilt. Gives each stroke when it ends, and returns how to stop.
 */
export function startSketching({ canvas, scene }: CesiumWidget, groundAt: (x: number, y: number) => Position | null, onStroke: (stroke: Position[]) => void) {
  const gestures = scene.screenSpaceCameraController
  const { inertiaTranslate, inertiaSpin } = gestures
  gestures.enableTranslate = gestures.enableRotate = false
  const overlay = document.createElementNS(svg, 'svg')
  overlay.classList.add('sketch')
  const lines = [0, 1].map(() => overlay.appendChild(document.createElementNS(svg, 'polyline')))
  canvas.parentElement?.append(overlay)
  let pointer: number | null = null
  let points: { x: number; y: number; z: number }[] = []
  let handover = 0

  function show() {
    for (const line of lines) line.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '))
  }
  function clear() {
    clearTimeout(handover)
    points = []
    show()
  }
  function start(event: PointerEvent) {
    if (pointer !== null) {
      // A second finger: it was a gesture to move the map.
      pointer = null
      clear()
      return
    }
    if (!event.isPrimary || event.button !== 0 || event.ctrlKey) return
    clear()
    pointer = event.pointerId
    canvas.setPointerCapture(pointer)
    add(event)
  }
  function add(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    points.push({ x: event.offsetX, y: event.offsetY, z: 0 })
    show()
  }
  function end(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    pointer = null
    const stroke = simplify(points, tolerance).map(({ x, y }) => groundAt(x, y)).filter((point) => point !== null)
    if (stroke.length > 1) onStroke(stroke)
    handover = window.setTimeout(clear, handoverMs)
  }
  function cancel(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    pointer = null
    clear()
  }

  const listeners = { pointerdown: start, pointermove: add, pointerup: end, pointercancel: cancel }
  for (const [name, listener] of Object.entries(listeners)) canvas.addEventListener(name as 'pointerdown', listener)
  return () => {
    for (const [name, listener] of Object.entries(listeners)) canvas.removeEventListener(name as 'pointerdown', listener)
    clearTimeout(handover)
    overlay.remove()
    gestures.enableTranslate = gestures.enableRotate = true
    // Cesium took the strokes for drags. Without this, the map would now drift with the speed of the last one.
    gestures.inertiaTranslate = gestures.inertiaSpin = 0
    canvas.addEventListener('pointerdown', () => Object.assign(gestures, { inertiaTranslate, inertiaSpin }), { once: true })
  }
}
