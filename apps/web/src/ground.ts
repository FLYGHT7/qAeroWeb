import { Cartesian2, Cartesian3, Cartographic } from 'cesium'
import type { Scene } from 'cesium'

/**
 * Meters over the ellipsoid. No land is this low: the shore of the Dead Sea is at about -430.
 * The first tiles of the terrain are so coarse that they cut through the Earth, kilometers below the ground.
 */
const lowestLand = -500

/** Ground point at the center of the 3D view. If only sky is visible there, the one under the camera. */
export function lookPoint(scene: Scene) {
  const { camera, canvas, globe } = scene
  const middle = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2)
  const ray = camera.getPickRay(middle)
  const found = ray && globe.pick(ray, scene)
  // The globe sometimes finds no ground although it is in view. The ellipsoid gives almost the same place.
  const ground = found && Cartographic.fromCartesian(found).height > lowestLand ? found : camera.pickEllipsoid(middle)
  if (!ground) return { position: camera.positionCartographic, distance: camera.positionCartographic.height }
  return { position: Cartographic.fromCartesian(ground), distance: Cartesian3.distance(camera.positionWC, ground) }
}

/**
 * Moves the camera up and down with the ground while the terrain replaces the flat map, until it has loaded.
 * Otherwise, the camera could end up under a mountain. Returns how to stop.
 */
export function followTerrain(scene: Scene) {
  const { camera, globe } = scene
  let last = 0
  const stop = scene.postRender.addEventListener(() => {
    const { longitude, latitude, height } = camera.positionCartographic
    const ground = globe.getHeight(camera.positionCartographic)
    if (ground === undefined || ground < lowestLand) return
    if (globe.tilesLoaded) stop()
    if (ground === last) return
    camera.setView({
      destination: Cartesian3.fromRadians(longitude, latitude, height + ground - last),
      orientation: { direction: camera.direction.clone(), up: camera.up.clone() },
    })
    last = ground
    scene.requestRender()
  })
  return stop
}
