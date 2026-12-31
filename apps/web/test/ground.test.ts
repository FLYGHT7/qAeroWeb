import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Cartesian3, Cartographic, Event, Ray } from 'cesium'
import type { Scene } from 'cesium'
import { followTerrain, lookPoint } from '../src/ground.ts'

const at = (height: number) => Cartesian3.fromDegrees(-86.85, 15.74, height)

/** Looks straight down from 1720 m. The heights are those of the terrain and the ellipsoid, if they are in view. */
function distanceTo(terrain?: number, ellipsoid?: number) {
  const camera = {
    positionWC: at(1720), positionCartographic: Cartographic.fromCartesian(at(1720)),
    getPickRay: () => new Ray(), pickEllipsoid: () => ellipsoid === undefined ? undefined : at(ellipsoid),
  }
  const globe = { pick: () => terrain === undefined ? undefined : at(terrain) }
  return Math.round(lookPoint({ camera, globe, canvas: { clientWidth: 800, clientHeight: 600 } } as unknown as Scene).distance)
}

test('the distance is measured to the terrain, also where it is below the ellipsoid', () => {
  assert.equal(distanceTo(1000, 0), 720)
  assert.equal(distanceTo(-430, 0), 2150)
})

test('terrain that is still loading does not put the ground kilometers below', () => {
  assert.equal(distanceTo(-19110, 0), 1720)
})

test('without terrain, the distance is measured to the ellipsoid, or to the point under the camera', () => {
  assert.equal(distanceTo(undefined, 0), 1720)
  assert.equal(distanceTo(), 1720)
  assert.equal(distanceTo(-19110), 1720)
})

type Frame = readonly [ground: number | undefined, tilesLoaded: boolean]

/** Height of the camera, which starts at 740 m, after each frame. */
function heightsAfter(frames: readonly Frame[], stopBefore = Infinity) {
  let height = 740
  const globe = { tilesLoaded: false, getHeight: (): number | undefined => undefined }
  const camera = {
    direction: new Cartesian3(0, 0, -1), up: new Cartesian3(0, 1, 0),
    get positionCartographic() { return Cartographic.fromCartesian(at(height)) },
    setView: ({ destination }: { destination: Cartesian3 }) => { height = Cartographic.fromCartesian(destination).height },
  }
  const postRender = new Event()
  const stop = followTerrain({ camera, globe, postRender, requestRender: () => {} } as unknown as Scene)
  return frames.map(([ground, tilesLoaded], index) => {
    if (index === stopBefore) stop()
    Object.assign(globe, { tilesLoaded, getHeight: () => ground })
    postRender.raiseEvent()
    return Math.round(height)
  })
}

test('the camera moves with the ground until the terrain has loaded', () => {
  // With real heights of Tegucigalpa. The next ground is another place, once the user moves.
  assert.deepEqual(
    heightsAfter([[undefined, true], [-15112, false], [-146, false], [992, false], [1011, true], [300, true]]),
    [740, 740, 594, 1732, 1751, 1751],
  )
  assert.deepEqual(heightsAfter([[-146, false], [992, false]], 1), [594, 594])
})
