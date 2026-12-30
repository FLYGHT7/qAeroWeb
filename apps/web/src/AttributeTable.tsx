import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { LayerSummary } from '../../../shared/viewer.ts'
import { columnsOf, rowsOf } from './attribute-table.ts'
import type { Sort } from './attribute-table.ts'
import { display } from './FeaturePanel.tsx'
import type { Feature } from './map-types.ts'
import { drawnWith } from './symbology.ts'
import type { HiddenValues, Properties } from './symbology.ts'
import { featureCount, formatNumber, t } from './language.ts'

const pageSize = 100

/** The attributes of the features that are drawn, over the bottom of the map. */
export function AttributeTable({ layer, features, loading, hidden, selected, onSelect, onClose }: {
  layer: LayerSummary; features: readonly Properties[]; loading: boolean; hidden: HiddenValues | undefined
  /** The chosen feature, if it is of this layer. */
  selected: number | undefined
  onSelect: (feature: Feature) => void; onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ field: null, descending: false })
  const [page, setPage] = useState(0)
  const filter = useDeferredValue(query)
  const scroller = useRef<HTMLDivElement>(null)
  const columns = useMemo(() => columnsOf(features, layer.hiddenFields), [features, layer.hiddenFields])
  const rows = useMemo(
    () => rowsOf(features, columns, drawnWith(layer.style, hidden), filter, sort), [features, columns, layer.style, hidden, filter, sort],
  )
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1)
  const current = Math.min(page, last)
  const first = current * pageSize
  const place = selected === undefined ? -1 : rows.findIndex(({ index }) => index === selected)

  useEffect(() => document.getElementById('table')?.focus({ preventScroll: true }), [])

  // A feature chosen on the map brings its row into view.
  useEffect(() => { if (place >= 0) setPage(Math.floor(place / pageSize)) }, [place])
  useEffect(() => {
    const box = scroller.current
    const row = box?.querySelector<HTMLElement>('[aria-current]')
    const head = box?.querySelector('thead')
    if (!box || !row || !head) return
    const top = row.offsetTop - head.offsetHeight
    if (box.scrollTop > top) box.scrollTop = top
    else box.scrollTop = Math.max(box.scrollTop, row.offsetTop + row.offsetHeight - box.clientHeight)
  }, [place, current])

  function turn(next: number) {
    setPage(next)
    if (scroller.current) scroller.current.scrollTop = 0
  }

  const heading = (field: string | null, text: string) => {
    const active = sort.field === field
    return (
      <th key={field === null ? 'number' : `field:${field}`} scope="col" aria-sort={!active ? undefined : sort.descending ? 'descending' : 'ascending'}>
        <button type="button" title={t('Sort by {name}', { name: text })} onClick={() => {
          setSort({ field, descending: active && !sort.descending })
          turn(0)
        }}>{text}<span aria-hidden>{!active ? '' : sort.descending ? ' ▾' : ' ▴'}</span></button>
      </th>
    )
  }

  return (
    <section className="glass attribute-table" id="table" aria-label={t('Attribute table of {name}', { name: layer.name })} tabIndex={-1}>
      <header>
        <h2>{layer.name}</h2>
        <small role="status">
          {loading ? t('Loading…') : last === 0 ? featureCount(rows.length)
            : t('{from} to {to} of {total} features', { from: formatNumber(first + 1), to: formatNumber(Math.min(first + pageSize, rows.length)), total: formatNumber(rows.length) })}
        </small>
        {last > 0 && (
          <div className="row">
            <button type="button" className="icon" aria-label={t('Previous rows')} title={t('Previous rows')} aria-disabled={current === 0}
              onClick={() => { if (current > 0) turn(current - 1) }}><ChevronLeft aria-hidden size={16} /></button>
            <button type="button" className="icon" aria-label={t('Next rows')} title={t('Next rows')} aria-disabled={current === last}
              onClick={() => { if (current < last) turn(current + 1) }}><ChevronRight aria-hidden size={16} /></button>
          </div>
        )}
        <input type="search" value={query} maxLength={100} autoComplete="off" spellCheck={false} aria-label={t('Filter rows')} placeholder={t('Filter rows')}
          onChange={(event) => { setQuery(event.currentTarget.value); turn(0) }} />
        <button type="button" onClick={onClose}>{t('Close')}</button>
      </header>
      <div ref={scroller} className="table-scroll">
        {!loading && (
          <table>
            <thead><tr>{heading(null, t('Number'))}{columns.map((name) => heading(name, name))}</tr></thead>
            <tbody>
              {rows.slice(first, first + pageSize).map(({ index, properties }) => {
                const choose = () => onSelect({ layerId: layer.id, index, properties })
                return (
                  <tr key={index} aria-current={index === selected || undefined} onClick={choose}>
                    <th scope="row">
                      <button type="button" aria-label={t('Go to feature {number}', { number: index + 1 })}
                        onClick={(event) => { event.stopPropagation(); choose() }}>{index + 1}</button>
                    </th>
                    {columns.map((name) => <td key={name}>{display(name, properties[name]).slice(0, 200)}</td>)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
