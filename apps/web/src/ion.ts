import { useSyncExternalStore } from 'react'
import { getConfig } from './api.ts'

/** Our own Cesium ion token, which the server keeps. Without it there is no terrain or buildings. */
let ionToken = ''
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Empty until the server answers, or if it has no token. */
export const useIonToken = () => useSyncExternalStore(subscribe, () => ionToken)

/** If it fails, the map works without terrain until the page reloads. */
export async function loadIonToken() {
  try {
    ionToken = (await getConfig()).cesiumToken
    for (const listener of listeners) listener()
  } catch (error) {
    console.error(error)
  }
}
