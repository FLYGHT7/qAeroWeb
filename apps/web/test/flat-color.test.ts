import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, ColorMaterialProperty, ConstantProperty, JulianDate, Material } from 'cesium'

// Cesium compares the values of a material with these browser classes, which Node does not have.
for (const name of ['HTMLCanvasElement', 'HTMLImageElement', 'ImageBitmap', 'OffscreenCanvas']) Reflect.set(globalThis, name, class {})
const { FlatColor } = await import('../src/flat-color.ts')
const now = JulianDate.now()

test('the fill gives off its color, so light does not change it', () => {
  const { shaderSource } = Material.fromType(new FlatColor(new ColorMaterialProperty(Color.RED)).getType())
  assert.match(shaderSource, /material\.diffuse = czm_gammaCorrect\(vec3\(0\.0\)\)/)
  assert.match(shaderSource, /material\.emission = czm_gammaCorrect\(color_\d+\.rgb\)/)
})

test('it follows the opacity of the color it wraps', () => {
  const fill = new ColorMaterialProperty(Color.RED.withAlpha(0.2))
  const flat = new FlatColor(fill)
  const material = Material.fromType(flat.getType())
  let changes = 0
  flat.definitionChanged.addEventListener(() => { changes += 1 })
  flat.getValue(now, material.uniforms)
  assert.equal(material.uniforms.color.alpha, 0.2)
  assert.equal(material.isTranslucent(), true)
  fill.color = new ConstantProperty(Color.RED)
  flat.getValue(now, material.uniforms)
  assert.equal(material.isTranslucent(), false)
  assert.ok(changes > 0)
})

test('areas of the same color are drawn together', () => {
  const flat = (color: Color) => new FlatColor(new ColorMaterialProperty(color))
  assert.equal(flat(Color.RED).equals(flat(Color.RED)), true)
  assert.equal(flat(Color.RED).equals(flat(Color.BLUE)), false)
  assert.equal(flat(Color.RED).equals(new ColorMaterialProperty(Color.RED)), false)
})
