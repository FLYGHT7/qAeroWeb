import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fillParameters, parametersOf } from '../src/svg-icon.ts'

const fill = '#ff8800'

test('the fill of a QGIS icon takes the color of the layer', () => {
  for (const [icon, expected] of [
    ['<path style="stroke:param(fill)#000080;stroke-width:2"/>', '<path style="stroke:#ff8800;stroke-width:2"/>'],
    ['<path style="fill:param(fill) #ffffff"/>', '<path style="fill:#ff8800"/>'],
    ['<path fill="param(fill) #FFF" d="M0 0"/>', '<path fill="#ff8800" d="M0 0"/>'],
    ["<path fill='param(fill)' d='M0 0'/>", "<path fill='#ff8800' d='M0 0'/>"],
    ['<path style="fill:param(fill)000080;opacity:1"/>', '<path style="fill:#ff8800;opacity:1"/>'],
    ['<path style="fill: param( fill )\n;opacity:1"/>', '<path style="fill: #ff8800\n;opacity:1"/>'],
  ]) assert.equal(fillParameters(icon, { fill }), expected)
})

test('the outline keeps its own colors until one is chosen', () => {
  const icon = '<g stroke="param(outline)#ffffff"/><g stroke="param(outline) 000080"/><g stroke="param(outline)"/>'
  assert.equal(fillParameters(icon, { fill }), '<g stroke="#ffffff"/><g stroke="#000080"/><g stroke="#000000"/>')
  assert.equal(fillParameters(icon, { fill, outline: '#123456' }), '<g stroke="#123456"/>'.repeat(3))
})

test('other parameters use the value written in the icon', () => {
  assert.equal(
    fillParameters('<g style="stroke-width:param(outline-width) 2.5;fill-opacity:param(fill-opacity);x:param(other)"/>', { fill }),
    '<g style="stroke-width:2.5;fill-opacity:1;x:inherit"/>',
  )
})

test('an icon without parameters does not change', () => {
  const icon = '<path style="fill:#000000" nodesatellites_param="F,0,0,1"/>'
  assert.equal(fillParameters(icon, { fill, outline: fill }), icon)
  assert.deepEqual(parametersOf(icon), { fill: false, outline: false })
  assert.deepEqual(parametersOf('<path style="fill:param(fill)#000;stroke:param(outline)#fff"/>'), { fill: true, outline: true })
})
