import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { GanttTask } from '../gantt/types.ts'
import { parseGanttDiagram } from '../gantt/parser.ts'
import { chartSpan, chooseTicks } from '../gantt/layout.ts'
import { formatAxis } from '../gantt/dates.ts'
import { CRIT_COLOR } from '../gantt/renderer.ts'
import { CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Gantt
//
// One row per task: its name, then its bar along a time axis of fixed width,
// then its tags written out right after the bar, since a plain-text drawing
// has no colors to tell them apart. Section headings stand on rows of their
// own, and the axis with its tick labels closes the chart:
//
//   Design
//     Requirements │███ done
//     Screens      │   ▓▓▓▓▓▓ active
//   Build
//     API          │         ██████ crit
//     Go/no-go     │               ◆
//                  └──┬───────┬───────┬──
//                     12/07   12/14   12/21
//
// A done task's bar is light (░), an active one's dense (▓). A vertical
// marker (`vert`) is a dotted column (┆) through the rows, its name on a line
// above them. Excluded days are not marked.
// ============================================================================

/**
 * Columns the time axis takes: with names of about 14 columns and a bar
 * ending at the axis's end with its tags, a chart fits an 80-column terminal.
 */
const AXIS_WIDTH = 48

/** The bar character a task takes. */
function barChar(task: GanttTask, useAscii: boolean): string {
  if (task.tags.includes('done')) return useAscii ? '-' : '░'
  if (task.tags.includes('active')) return useAscii ? '=' : '▓'
  return useAscii ? '#' : '█'
}

export function renderGanttAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  const diagram = parseGanttDiagram(lines)
  const { useAscii } = config

  const V = useAscii ? '|' : '│'
  const H = useAscii ? '-' : '─'
  const corner = useAscii ? '+' : '└'
  const tick = useAscii ? '+' : '┬'
  const milestone = useAscii ? '*' : '◆'

  const { from, to } = chartSpan(diagram)
  // The column a time falls in, 0 to AXIS_WIDTH
  const col = (t: number): number => Math.round(((t - from) / (to - from)) * AXIS_WIDTH)

  const indent = diagram.sections.some(section => section.name) ? '  ' : ''
  const nameW = Math.max(
    0,
    ...diagram.sections.map(section => section.name.length),
    ...diagram.sections.flatMap(section => section.tasks.map(task => indent.length + task.name.length)),
  )

  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  const colored = (s: string, task: GanttTask): string => {
    if (colorMode === 'none') return s
    if (task.tags.includes('crit')) return colorizeText(s, CRIT_COLOR, colorMode)
    if (task.tags.includes('active')) return colorizeText(s, accent, colorMode)
    return s
  }

  const out: string[] = []
  if (diagram.title) out.push(diagram.title, '')

  // Vertical markers: a dotted column through the task rows, and the names on
  // a line above them, each starting over its column. A name that would run
  // into the one before is left out
  const markerCols = diagram.markers.map(marker => ({ name: marker.name, at: Math.min(AXIS_WIDTH - 1, col(marker.at)) }))
  if (markerCols.length > 0) {
    let names = ''
    for (const { name, at } of [...markerCols].sort((a, b) => a.at - b.at)) {
      if (names.length > 0 && names.length + 1 > at) continue
      names = names.padEnd(at) + name
    }
    out.push(`${' '.repeat(nameW)}  ${names}`)
  }
  const blank = Array.from({ length: AXIS_WIDTH }, () => ' ')
  for (const { at } of markerCols) blank[at] = useAscii ? ':' : '┆'

  for (const section of diagram.sections) {
    if (section.name) out.push(section.name)
    for (const task of section.tasks) {
      let start: number
      let mark: string
      if (task.tags.includes('milestone')) {
        // At the middle of its span, as in the SVG
        start = Math.min(AXIS_WIDTH - 1, col((task.start + task.renderEnd) / 2))
        mark = milestone
      } else {
        start = Math.min(AXIS_WIDTH - 1, col(task.start))
        // A task with no length still shows as one character
        const end = Math.max(start + 1, col(task.renderEnd))
        mark = barChar(task, useAscii).repeat(end - start)
      }
      // Tags are written right after the bar; a milestone's shows in its mark.
      // The bar and its tags cover the marker columns they cross
      const tags = task.tags.filter(tag => tag !== 'milestone')
      const tail = tags.length > 0 ? ` ${tags.join(' ')}` : ''
      const before = blank.slice(0, start).join('')
      const after = blank.slice(start + mark.length + tail.length).join('')
      out.push(`${(indent + task.name).padEnd(nameW)} ${V}${before}${colored(mark, task)}${tail}${after}`.trimEnd())
    }
  }

  // The axis: a tick mark under each tick time, its label starting below it.
  // A label that would run into the one before is left out
  const sample = formatAxis(from, diagram.axisFormat)
  const room = Math.max(2, Math.floor(AXIS_WIDTH / (sample.length + 2)))
  const ticks = chooseTicks(diagram, from, to, room).map(t => ({ at: col(t), label: formatAxis(t, diagram.axisFormat) }))
  const axis: string[] = Array.from({ length: AXIS_WIDTH + 1 }, () => H)
  for (const { at } of ticks) axis[Math.min(at, AXIS_WIDTH)] = tick
  let labels = ''
  for (const { at, label } of ticks) {
    if (labels.length > 0 && labels.length + 1 > at) continue
    labels = labels.padEnd(at) + label
  }
  out.push(`${' '.repeat(nameW)} ${corner}${axis.join('')}`)
  out.push(`${' '.repeat(nameW)}  ${labels}`.trimEnd())

  return out.join('\n')
}
