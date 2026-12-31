/** The side of the map where the Layers panel goes. The other panels and the chosen feature go on the opposite one. */
export type Side = 'left' | 'right'

const storageKey = 'layers-side'

/** On the left unless it was moved in this browser. */
export function savedSide(): Side {
  try {
    if (localStorage.getItem(storageKey) === 'right') return 'right'
  } catch { /* No storage: the choice lasts until the page reloads. */ }
  return 'left'
}

export function saveSide(side: Side) {
  try {
    localStorage.setItem(storageKey, side)
  } catch { /* No storage. */ }
}
