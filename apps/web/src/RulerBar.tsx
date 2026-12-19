import { lazy, Suspense, useEffect } from 'react'
import type { Position } from './map-types.ts'

// La cuenta usa Cesium, que se carga aparte con el mapa.
const Total = lazy(async () => {
  const [{ distances }, { distanceText }] = await Promise.all([import('./ruler.ts'), import('./distance.ts')])
  return { default: ({ points }: { points: readonly Position[] }) => <strong>{distanceText(distances(points).at(-1) ?? 0)}</strong> }
})

export function RulerBar({ points, onUndo, onClear, onClose }: {
  points: readonly Position[]; onUndo: () => void; onClear: () => void; onClose: () => void
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="glass ruler" role="group" aria-label="Regla">
      <p role="status">
        {points.length === 0 ? 'Pulsa el mapa para empezar a medir.'
          : points.length === 1 ? 'Pulsa otro punto para ver la distancia.'
            : <Suspense fallback="…">Total: <Total points={points} /></Suspense>}
      </p>
      <div className="row">
        {points.length > 0 && <button type="button" onClick={onUndo}>Deshacer</button>}
        {points.length > 1 && <button type="button" onClick={onClear}>Borrar</button>}
        <button type="button" onClick={onClose}>Terminar</button>
      </div>
    </div>
  )
}
