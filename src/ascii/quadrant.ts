import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import { parseQuadrantDiagram } from '../quadrant/parser.ts'
import { CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Quadrant chart
//
// The plot is a box split in four. Each quadrant's name is written into the
// line at its top: the top border for quadrants 2 and 1, the middle divider
// for 3 and 4, so it sits at the top of its quadrant as in Mermaid and no
// point is ever drawn over it. A point is its number, from 1 in the order
// written, at its place, or at the nearest free cell when that one is taken;
// a list under the chart gives each number's name and coordinates:
//
//                             Reach and engagement
//
//              ┌─── Need to promote ────┬─── We should expand ───┐
//              │                        │                        │
//         High │                        │                        │
//   Engagement │                 6      │                        │
//              │                        │  3                     │
//              │              1         │                        │
//              ├───── Re-evaluate ──────┼─── May be improved ────┤
//              │                        │                        │
//          Low │                   5    │            4           │
//   Engagement │                      2 │                        │
//              │                        │                        │
//              │                        │                        │
//              └────────────────────────┴────────────────────────┘
//                      Low Reach                High Reach
//
//   1 Campaign A (0.3, 0.6)
//   2 Campaign B (0.45, 0.23)
//
// The y-axis labels stand left of the plot, wrapped at spaces and centered
// on their halves, as text cannot be turned on its side. The x-axis labels
// are centered under their halves, or above the plot when it has no points,
// as in Mermaid. Text is never cut or overwritten, so a caller that stands
// two-cell letters in for wide ones keeps each pair whole.
// ============================================================================

/** Columns each half of the plot takes inside its borders, at least. */
const HALF_W = 24
/** Rows each half of the plot takes, at least, its dividing line apart. */
const HALF_H = 5

/** Words joined into lines no wider than `width`; a longer word stands alone. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = []
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1]
    if (last !== undefined && last.length + 1 + word.length <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

export function renderQuadrantAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  const chart = parseQuadrantDiagram(lines)
  const ascii = config.useAscii
  const ch = {
    h: ascii ? '-' : '─',
    v: ascii ? '|' : '│',
    tl: ascii ? '+' : '┌',
    tr: ascii ? '+' : '┐',
    bl: ascii ? '+' : '└',
    br: ascii ? '+' : '┘',
    tDown: ascii ? '+' : '┬',
    tUp: ascii ? '+' : '┴',
    tRight: ascii ? '+' : '├',
    tLeft: ascii ? '+' : '┤',
    cross: ascii ? '+' : '┼',
  }
  const hasPoints = chart.points.length > 0
  const [q1 = '', q2 = '', q3 = '', q4 = ''] = chart.quadrantLabels
  const xLow = chart.xAxis?.low ?? ''
  const xHigh = chart.xAxis?.high ?? ''
  const yLow = chart.yAxis?.low ?? ''
  const yHigh = chart.yAxis?.high ?? ''

  // Each half wide enough for its quadrant names, with two line cells and a
  // space on each side, and for its x-axis label
  const halfW = Math.max(
    HALF_W,
    ...[q1, q2, q3, q4].map(name => (name ? name.length + 6 : 0)),
    xHigh ? Math.max(xLow.length, xHigh.length) + 2 : 0,
  )
  const halfH = HALF_H

  // The y-axis labels, wrapped to fit their halves; the gutter takes the widest line
  const wrapToFit = (label: string): string[] => {
    if (!label) return []
    let width = Math.max(10, ...label.split(/\s+/).map(word => word.length))
    let wrapped = wrap(label, width)
    while (wrapped.length > halfH) wrapped = wrap(label, ++width)
    return wrapped
  }
  const yTop = wrapToFit(yHigh)
  const yBottom = wrapToFit(yLow)
  const gutter = Math.max(0, ...yTop.map(l => l.length), ...yBottom.map(l => l.length))

  // Columns: the left border, the middle divider and the right border
  const left = gutter > 0 ? gutter + 1 : 0
  const mid = left + halfW + 1
  const right = mid + halfW + 1
  const width = right + 1

  // Rows: the title, the x-axis labels when above, then the plot
  const out: string[] = []
  const titleRows = chart.title ? 2 : 0
  const xAbove = !hasPoints && (xLow || xHigh) ? 1 : 0
  const top = titleRows + xAbove
  const middle = top + halfH + 1
  const bottom = middle + halfH + 1

  const grid: string[][] = Array.from({ length: bottom + 1 }, () => Array.from({ length: width }, () => ' '))
  // Cells no point may take: text, borders and corners
  const taken = new Set<string>()
  const at = (row: number, col: number): string => `${row},${col}`
  const put = (row: number, col: number, s: string, keep = true): void => {
    for (let i = 0; i < s.length; i++) {
      grid[row]![col + i] = s[i]!
      if (keep) taken.add(at(row, col + i))
    }
  }

  // The box: borders, dividers and the corners and joints where they meet
  for (let col = left; col <= right; col++) {
    put(top, col, ch.h)
    put(bottom, col, ch.h)
    grid[middle]![col] = ch.h
  }
  for (let row = top; row <= bottom; row++) {
    put(row, left, ch.v)
    put(row, right, ch.v)
    grid[row]![mid] = ch.v
  }
  put(top, left, ch.tl)
  put(top, mid, ch.tDown)
  put(top, right, ch.tr)
  put(middle, left, ch.tRight)
  grid[middle]![mid] = ch.cross
  put(middle, right, ch.tLeft)
  put(bottom, left, ch.bl)
  put(bottom, mid, ch.tUp)
  put(bottom, right, ch.br)

  // Quadrant names, centered in the line at the top of their quadrant
  const nameIn = (row: number, from: number, name: string): void => {
    if (!name) return
    const label = ` ${name} `
    put(row, from + 1 + Math.floor((halfW - label.length) / 2), label)
  }
  nameIn(top, left, q2)
  nameIn(top, mid, q1)
  nameIn(middle, left, q3)
  nameIn(middle, mid, q4)

  // The y-axis labels, right-aligned against the plot and centered on their halves
  const yLabel = (wrapped: string[], firstRow: number): void => {
    const start = firstRow + Math.floor((halfH - wrapped.length) / 2)
    wrapped.forEach((line, i) => put(start + i, gutter - line.length, line))
  }
  if (yHigh) {
    yLabel(yTop, top + 1)
    yLabel(yBottom, middle + 1)
  } else {
    // A low end alone, at the bottom half as Mermaid starts it at the bottom corner
    yLabel(yBottom, middle + 1)
  }

  // Points: each number at its place, or the nearest free cells inside the box
  const inside: Array<{ row: number; col: number }> = []
  for (let row = top + 1; row < bottom; row++) {
    for (let col = left + 1; col < right; col++) inside.push({ row, col })
  }
  const numberCells = new Set<string>()
  const numbers = chart.points.map((p, i) => {
    const label = String(i + 1)
    const want = { row: top + 1 + Math.round((1 - p.y) * (bottom - top - 2)), col: left + 1 + Math.round(p.x * (right - left - 2)) }
    const free = (cell: { row: number; col: number }): boolean => {
      for (let k = 0; k < label.length; k++) {
        if (cell.col + k >= right || taken.has(at(cell.row, cell.col + k))) return false
      }
      // A number right beside another would read as one number (5 and 4 as 54)
      return !numberCells.has(at(cell.row, cell.col - 1)) && !numberCells.has(at(cell.row, cell.col + label.length))
    }
    // Rows are about twice as tall as columns are wide, so a row away counts double
    const distance = (cell: { row: number; col: number }): number => ((cell.row - want.row) * 2) ** 2 + (cell.col - want.col) ** 2
    const spot = [...inside].sort((a, b) => distance(a) - distance(b)).find(free)
    if (spot) {
      put(spot.row, spot.col, label)
      for (let k = 0; k < label.length; k++) numberCells.add(at(spot.row, spot.col + k))
    }
    return spot ? { ...spot, label } : undefined
  })

  // The x-axis labels, centered under their halves, or from the left corner for a low end alone
  const xRow: string[] = Array.from({ length: width }, () => ' ')
  const xPut = (col: number, s: string): void => {
    for (let i = 0; i < s.length; i++) xRow[Math.max(0, col) + i] = s[i]!
  }
  if (xHigh) {
    xPut(left + 1 + Math.floor((halfW - xLow.length) / 2), xLow)
    xPut(mid + 1 + Math.floor((halfW - xHigh.length) / 2), xHigh)
  } else if (xLow) {
    xPut(left, xLow)
  }
  const xLine = xRow.join('').trimEnd()

  if (chart.title) {
    out.push(`${' '.repeat(Math.max(0, left + Math.floor((right - left + 1 - chart.title.length) / 2)))}${chart.title}`, '')
  }
  if (xAbove) out.push(xLine)

  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  for (let row = top; row <= bottom; row++) {
    let line = grid[row]!.join('')
    if (colorMode !== 'none') {
      // Color the numbers on this row, from the right so earlier columns stay put
      for (const n of numbers.filter(n => n && n.row === row).sort((a, b) => b!.col - a!.col)) {
        line = line.slice(0, n!.col) + colorizeText(n!.label, accent, colorMode) + line.slice(n!.col + n!.label.length)
      }
    }
    out.push(line.trimEnd())
  }
  if (!xAbove && xLine) out.push(xLine)

  // The list of points
  if (hasPoints) {
    const numberW = String(chart.points.length).length
    out.push('')
    chart.points.forEach((p, i) => {
      out.push(`${String(i + 1).padStart(numberW)} ${p.label} (${p.x}, ${p.y})`)
    })
  }

  return out.join('\n')
}
