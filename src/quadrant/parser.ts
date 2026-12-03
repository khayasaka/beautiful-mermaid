import type { QuadrantAxis, QuadrantChart, QuadrantPoint, QuadrantPointStyle } from './types.ts'

// ============================================================================
// Quadrant chart parser
//
// Supported syntax (Mermaid's, without the frontmatter options):
//   quadrantChart
//   title <text>
//   x-axis Left --> Right            — or only `Left`, or `Left -->`
//   y-axis Bottom --> Top            — or only `Bottom`, or `Bottom -->`
//   quadrant-1 <text>                — quadrants 1..4
//   Name: [x, y]                     — a name may be quoted: "Name"
//   Name:::class: [x, y] radius: 10, color: #ff3300, stroke-color: #10f0f0, stroke-width: 5px
//   classDef class color: #109060, radius: 10
//   accTitle / accDescr               — read and dropped
//
// The checks follow Mermaid's quadrant.jison and quadrantDb.ts: a coordinate
// is 1, 0 or 0.<digits>, so one outside 0..1 fails the chart; a style takes
// only the four names above, each value in its form, or the chart fails. A
// class no classDef defines is ignored, as in Mermaid.
// ============================================================================

/** A coordinate as Mermaid's lexer reads it. */
const COORDINATE = /^(?:1|0(?:\.\d+)?)$/

/** Text that may be quoted, or a markdown string ("`…`"), with the quotes dropped. */
function unquote(text: string): string {
  const trimmed = text.trim()
  const md = /^"`([\s\S]*)`"$/.exec(trimmed)
  if (md) return md[1]!
  const quoted = /^"([^"]*)"$/.exec(trimmed)
  return quoted ? quoted[1]! : trimmed
}

/** Parses the comma-separated styles of a point or a classDef, as Mermaid's parseStyles does. */
export function parseStyles(text: string): QuadrantPointStyle {
  const style: QuadrantPointStyle = {}
  for (const part of text.split(',')) {
    const [key = '', value = ''] = part.trim().split(/\s*:\s*/)
    const hex = (): string => {
      if (!/^#?(?:[\dA-Fa-f]{6}|[\dA-Fa-f]{3})$/.test(value)) {
        throw new Error(`Quadrant chart: ${key} "${value}" is not a hex code`)
      }
      // Mermaid takes the code with or without '#'; SVG needs it
      return value.startsWith('#') ? value : `#${value}`
    }
    switch (key) {
      case 'radius':
        if (!/^\d+$/.test(value)) throw new Error(`Quadrant chart: radius "${value}" is not a number`)
        style.radius = parseInt(value, 10)
        break
      case 'color':
        style.color = hex()
        break
      case 'stroke-color':
        style.strokeColor = hex()
        break
      case 'stroke-width':
        if (!/^\d+px$/.test(value)) throw new Error(`Quadrant chart: stroke-width "${value}" is not a number of pixels`)
        style.strokeWidth = value
        break
      default:
        throw new Error(`Quadrant chart: the style "${key}" is not supported`)
    }
  }
  return style
}

/** A point's styles: its class's, overridden by those written on it, as in Mermaid. */
export function pointStyle(chart: QuadrantChart, point: QuadrantPoint): QuadrantPointStyle {
  const fromClass = point.className ? chart.classDefs[point.className] ?? {} : {}
  return { ...fromClass, ...point.style }
}

/** An axis line's text after `x-axis` or `y-axis`: low end, then high end. */
function readAxis(text: string): QuadrantAxis {
  const match = /^(.*?)\s*-->\s*(.*)$/.exec(text)
  if (!match) return { low: unquote(text) || undefined, min: 0, max: 1 }
  const low = unquote(match[1]!)
  const high = unquote(match[2]!)
  // `Left -->` with nothing after: Mermaid writes the arrow after the text
  if (!high) return { low: low ? `${low} ⟶ ` : undefined, min: 0, max: 1 }
  return { low: low || undefined, high, min: 0, max: 1 }
}

export function parseQuadrantDiagram(lines: string[]): QuadrantChart {
  const chart: QuadrantChart = { quadrantLabels: ['', '', '', ''], points: [], classDefs: {} }
  let xAxis: QuadrantAxis = { min: 0, max: 1 }
  let yAxis: QuadrantAxis = { min: 0, max: 1 }
  let inAccDescr = false
  let seenHeader = false

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('%%')) continue

    // A multi-line accDescr { … } block
    if (inAccDescr) {
      if (line.includes('}')) inAccDescr = false
      continue
    }
    if (/^accDescr\s*\{/.test(line)) {
      inAccDescr = !line.includes('}')
      continue
    }
    if (/^(?:accTitle|accDescr)\s*:/.test(line)) continue

    // The header only as the first line, so a point named "quadrantChart …" is a point
    if (!seenHeader && /^quadrantChart(?:\s|$)/i.test(line)) {
      seenHeader = true
      continue
    }
    seenHeader = true

    // Keywords are read in any case, as Mermaid's lexer is case-insensitive
    const titleMatch = line.match(/^title\s+(.+)$/i)
    if (titleMatch) {
      chart.title = titleMatch[1]!.trim()
      continue
    }

    const axisMatch = line.match(/^(x|y)-axis\s+(.*)$/i)
    if (axisMatch) {
      if (axisMatch[1]!.toLowerCase() === 'x') xAxis = readAxis(axisMatch[2]!)
      else yAxis = readAxis(axisMatch[2]!)
      continue
    }

    const quadrantMatch = line.match(/^quadrant-([1-4])\s+(.+)$/i)
    if (quadrantMatch) {
      chart.quadrantLabels[parseInt(quadrantMatch[1]!, 10) - 1] = unquote(quadrantMatch[2]!)
      continue
    }

    const classDefMatch = line.match(/^classDef\s+(\w+)\s+(.+)$/i)
    if (classDefMatch) {
      chart.classDefs[classDefMatch[1]!] = parseStyles(classDefMatch[2]!)
      continue
    }

    // Name, an optional :::class, the coordinates, then optional styles
    const pointMatch = line.match(/^("[^"]*"|.+?)(?::::(\w+))?\s*:\s*\[\s*([^,\]]*?)\s*,\s*([^\]]*?)\s*\]\s*(.*)$/)
    if (pointMatch) {
      const [, name, className, x, y, styles] = pointMatch
      if (!COORDINATE.test(x!) || !COORDINATE.test(y!)) {
        throw new Error(`Quadrant chart: the coordinates in "${line}" must be from 0 to 1`)
      }
      const point: QuadrantPoint = { label: unquote(name!), x: parseFloat(x!), y: parseFloat(y!) }
      if (className) point.className = className
      if (styles) point.style = parseStyles(styles)
      chart.points.push(point)
      continue
    }

    throw new Error(`Invalid quadrant chart line: "${line}"`)
  }

  chart.xAxis = xAxis
  chart.yAxis = yAxis
  return chart
}
