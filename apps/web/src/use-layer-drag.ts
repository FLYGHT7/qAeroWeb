import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { dropAt } from './layer-drag.ts'
import type { Dragged, Drop, Row } from './layer-drag.ts'
import type { Block } from './layer-groups.ts'

/** Pixels from the edge of the panel where the list scrolls by itself. */
const edge = 40

/** Moves the entries of a list with the mouse or a finger. Each one says what it is in `data-row`. */
export function useLayerDrag(blocks: readonly Block[], onDrop: (dragged: Dragged, drop: Drop) => Promise<void>) {
  const list = useRef<HTMLUListElement>(null)
  const [drag, setDrag] = useState<{ dragged: Dragged; drop: Drop | null } | null>(null)
  const cancel = useRef<() => void>(undefined)
  useEffect(() => () => cancel.current?.(), [])
  // The list may change while something is dragged.
  const latest = useRef({ blocks, onDrop })
  useEffect(() => { latest.current = { blocks, onDrop } })

  function start(event: PointerEvent<HTMLElement>, dragged: Dragged) {
    const scroller = list.current?.closest('.panel-body')
    if (event.button !== 0 || drag || !scroller) return
    // Otherwise the text of the panel is selected.
    event.preventDefault()
    const grip: HTMLElement = event.currentTarget
    grip.setPointerCapture(event.pointerId)
    const listening = new AbortController()
    const { signal } = listening
    const from = event.clientY
    let y = from
    let drop: Drop | null = null
    let frame = 0

    function place() {
      const rows = [...list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []].filter((row) => row.getClientRects().length).map((row): Row => {
        const { top, bottom } = row.getBoundingClientRect()
        return { kind: row.dataset.row as Row['kind'], id: row.dataset.id!, top, bottom }
      })
      drop = dropAt(rows, latest.current.blocks, dragged, y)
      setDrag({ dragged, drop })
    }
    function scroll() {
      const { top, bottom } = scroller!.getBoundingClientRect()
      const step = y < top + edge ? -8 : y > bottom - edge ? 8 : 0
      const before = scroller!.scrollTop
      if (step && drop) scroller!.scrollTop += step
      if (scroller!.scrollTop !== before) place()
      frame = requestAnimationFrame(scroll)
    }
    function stop() {
      listening.abort()
      cancelAnimationFrame(frame)
      setDrag(null)
    }
    cancel.current = stop
    frame = requestAnimationFrame(scroll)

    grip.addEventListener('pointermove', ({ clientY }) => {
      y = clientY
      // A click is not a drag.
      if (drop || Math.abs(y - from) > 4) place()
    }, { signal })
    grip.addEventListener('pointerup', () => {
      const target = drop
      stop()
      if (!target) return
      // The mark stays until the new order arrives.
      setDrag({ dragged, drop: target })
      void latest.current.onDrop(dragged, target).finally(() => setDrag(null))
    }, { signal })
    grip.addEventListener('lostpointercapture', stop, { signal })
    document.addEventListener('keydown', (pressed) => {
      if (pressed.key !== 'Escape') return
      pressed.stopPropagation()
      stop()
    }, { signal, capture: true })
  }

  const same = (a: Dragged | null | undefined, b: Dragged) => a?.kind === b.kind && a.id === b.id
  return {
    list, start,
    /** What an entry of the list needs to show the drag. */
    marks: (entry: Dragged) => ({ dragging: same(drag?.dragged, entry), edge: same(drag?.drop, entry) ? drag?.drop?.edge : undefined }),
  }
}
