import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import { parseRadarDiagram } from '../radar/parser.ts'
import { formatValue } from '../treemap/layout.ts'
import { getSeriesColor, CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Radar
//
// A web of curves cannot be read in text, so each axis is a heading, with a
// bar for each curve under it, from min to max as in the picture, and the
// curve's value over max:
//
//   Restaurant Comparison
//
//   Food Quality
//     Restaurant A  ████████████████░░░░  4 / 5
//     Restaurant B  ████████████░░░░░░░░  3 / 5
//
//   Service
//     Restaurant A  ████████████░░░░░░░░  3 / 5
//     Restaurant B  ████████████████░░░░  4 / 5
//
// Curves are in the order written, each with its own color, so the curves
// can be compared along each axis. A curve with a different number of
// values than axes is left out, as in the picture. Names are never cut, so
// a caller that stands two-cell letters in for wide ones keeps each pair
// whole: long names take columns from the bar instead, and where even the
// shortest bar does not fit, it is left out.
// ============================================================================

/** Columns the bar takes, at most. */
const BAR_WIDTH = 20
/** Columns the bar takes, at least, when it is drawn. */
const MIN_BAR_WIDTH = 10
/** The terminal width the bar shrinks to fit. */
const MAX_LINE_WIDTH = 80
/** The curves' indentation under each axis. */
const INDENT = '  '

export function renderRadarAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  // Statements need no line breaks between them, so the text is parsed whole
  const chart = parseRadarDiagram(text)
  const { axes, options } = chart
  const curves = chart.curves.filter(curve => curve.values.length === axes.length)

  const out: string[] = []
  if (chart.title) out.push(chart.title)
  if (curves.length === 0) {
    // Nothing to compare: the axes alone, as the picture draws them without curves
    if (chart.title) out.push('')
    out.push(...axes.map(axis => axis.label))
    return out.join('\n')
  }

  // The value at the rim, as in the picture: max where given, else the
  // largest value of all the curves, those left out included
  const allValues = chart.curves.flatMap(curve => curve.values)
  const max = options.max ?? Math.max(...allValues)
  const min = options.min
  const maxText = formatValue(max)

  const filled = config.useAscii ? '#' : '█'
  const empty = config.useAscii ? '.' : '░'
  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  const colors = curves.map((_, i) => (curves.length === 1 ? accent : getSeriesColor(i, accent, theme.bg)))

  const labelWidth = Math.max(...curves.map(curve => curve.label.length))
  const valueWidth = Math.max(...curves.flatMap(curve => curve.values.map(value => formatValue(value).length)))
  // Long names take columns from the bar, so the line still fits the terminal where it can.
  // Where even the shortest bar does not fit, the bar is left out, as names are never cut.
  const fixedWidth = INDENT.length + labelWidth + 2 + 2 + valueWidth + ` / ${maxText}`.length
  const roomForBar = MAX_LINE_WIDTH - fixedWidth
  const barWidth = roomForBar < MIN_BAR_WIDTH ? 0 : Math.min(BAR_WIDTH, roomForBar)

  /** The filled cells for a value: clipped to min..max, and none where max is not above min, as the picture draws such curves at the center. */
  const cellsOf = (value: number): number => {
    if (max <= min) return 0
    const clipped = Math.min(Math.max(value, min), max)
    const cells = Math.round(((clipped - min) / (max - min)) * barWidth)
    // A value above min gets at least one cell, so it is not mistaken for min
    return clipped > min ? Math.max(1, cells) : cells
  }

  axes.forEach((axis, a) => {
    if (out.length > 0) out.push('')
    out.push(axis.label)
    curves.forEach((curve, c) => {
      const value = curve.values[a]!
      const label = curve.label.padEnd(labelWidth)
      const valueText = `${formatValue(value).padStart(valueWidth)} / ${maxText}`
      if (barWidth === 0) {
        out.push(`${INDENT}${label}  ${valueText}`)
        return
      }
      const cells = cellsOf(value)
      const done = filled.repeat(cells)
      const bar = (colorMode === 'none' || cells === 0 ? done : colorizeText(done, colors[c]!, colorMode)) + empty.repeat(barWidth - cells)
      out.push(`${INDENT}${label}  ${bar}  ${valueText}`)
    })
  })
  return out.join('\n')
}
