const storageKey = 'feature-place'

/** Whether the chosen feature is shown in a popup beside it. In a panel unless it was changed in this browser. */
export function savedPopup(): boolean {
  try {
    return localStorage.getItem(storageKey) === 'popup'
  } catch { return false /* No storage: the choice lasts until the page reloads. */ }
}

export function savePopup(popup: boolean) {
  try {
    localStorage.setItem(storageKey, popup ? 'popup' : 'panel')
  } catch { /* No storage. */ }
}

interface Size { width: number; height: number }

const gap = 14
const within = (value: number, room: number) => Math.max(0, Math.min(value, room))

/** Where the popup goes in the free area of the map: beside its point, or above or below it if there is no room. It never leaves the area. */
export function popupPlace(point: { x: number; y: number }, popup: Size, area: Size): { left: number; top: number } {
  const room = { x: area.width - popup.width, y: area.height - popup.height }
  const after = { x: point.x + gap, y: point.y + gap }
  const before = { x: point.x - gap - popup.width, y: point.y - gap - popup.height }
  if (after.x <= room.x || before.x >= 0) {
    return { left: within(after.x <= room.x ? after.x : before.x, room.x), top: within(after.y, room.y) }
  }
  return { left: within(point.x - popup.width / 2, room.x), top: within(after.y <= room.y ? after.y : before.y, room.y) }
}
