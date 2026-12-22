export interface IconColors {
  fill: string
  /** Without it, each part keeps the outline written in the icon. */
  outline?: string
}

/** `param(fill) #000080`, as QGIS writes it: a name and, optionally, the value for programs that do not know it. */
const parameter = /param\(\s*([\w-]+)\s*\)[^\S\r\n]*([^;"'<>\r\n]*)/g

const withoutDefault: Readonly<Record<string, string>> = {
  outline: '#000000', 'outline-width': '1', 'fill-opacity': '1', 'outline-opacity': '1',
}

/** Some icons forget the # of the color. */
const asColor = (value: string) => /^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? `#${value}` : value

/** Fills in the parameters of a QGIS icon. Browsers do not know them and would leave those parts unpainted. */
export function fillParameters(svg: string, { fill, outline }: IconColors): string {
  return svg.replace(parameter, (_text, name: string, rest: string) => {
    const value = rest.trim()
    if (name === 'fill') return fill
    if (name === 'outline') return outline ?? (asColor(value) || withoutDefault.outline)
    return value || (withoutDefault[name] ?? 'inherit')
  })
}

/** Whether the icon lets its fill or its outline change color. */
export function parametersOf(svg: string): { fill: boolean; outline: boolean } {
  const names = new Set([...svg.matchAll(parameter)].map(([, name]) => name))
  return { fill: names.has('fill'), outline: names.has('outline') }
}
