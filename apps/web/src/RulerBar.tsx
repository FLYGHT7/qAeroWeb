import { lazy, Suspense, useEffect } from 'react'
import type { Position } from './map-types.ts'
import { t } from './language.ts'

// The calculation uses Cesium, which is loaded separately with the map.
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
    <div className="glass ruler" role="group" aria-label={t('Ruler')}>
      <p role="status">
        {points.length === 0 ? t('Click the map to start measuring.')
          : points.length === 1 ? t('Click another point to see the distance.')
            : <Suspense fallback="…">Total: <Total points={points} /></Suspense>}
      </p>
      <div className="row">
        {points.length > 0 && <button type="button" onClick={onUndo}>{t('Undo')}</button>}
        {points.length > 1 && <button type="button" onClick={onClear}>{t('Clear')}</button>}
        <button type="button" onClick={onClose}>{t('Done')}</button>
      </div>
    </div>
  )
}
