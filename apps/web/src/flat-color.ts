import { Color, ColorMaterialProperty, Material } from 'cesium'
import type { JulianDate } from 'cesium'

const type = 'FlatColor'
// Creating a material with a new type registers it, and Cesium finds it by that name.
new Material({
  fabric: { type, uniforms: { color: Color.WHITE }, components: { diffuse: 'vec3(0.0)', emission: 'color.rgb', alpha: 'color.a' } },
}).translucent = ({ uniforms }: { uniforms: { color: Color } }) => uniforms.color.alpha < 1

/**
 * A fill that light does not change. Cesium shades the areas drawn at a height, and in 2D it makes them darker.
 * This one gives off its color instead of reflecting it, so it looks the same in 2D and 3D.
 */
export class FlatColor {
  readonly fill: ColorMaterialProperty

  constructor(fill: ColorMaterialProperty) {
    this.fill = fill
  }

  get isConstant() { return this.fill.isConstant }
  get definitionChanged() { return this.fill.definitionChanged }
  getType() { return type }
  getValue(time?: JulianDate, result?: object) { return this.fill.getValue(time, result) }
  equals(other?: unknown) { return other instanceof FlatColor && this.fill.equals(other.fill) }
}
