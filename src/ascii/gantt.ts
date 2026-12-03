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
// then its tags written out, since a plain-text drawing has no colors to tell
// them apart. Section headings stand on rows of their own, and the axis with
// its tick labels closes the chart:
//
//   Design
//     Requirements │███                     done
//     Screens      │   ▓▓▓▓▓▓               active
//   Build
//     API          │         ██████         crit
//     Go/no-go     │               ◆
//                  └──┬───────┬───────┬──
//                     12/07   12/14   12/21
//
// A done task's bar is light (░), an active one's dense (▓). Excluded days
// are not marked.
// ============================================================================

/** Columns the time axis takes. */
const AXIS_WIDTH = 60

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

  for (const section of diagram.sections) {
    if (section.name) out.push(section.name)
    for (const task of section.tasks) {
      let bar: string
      if (task.tags.includes('milestone')) {
        // At the middle of its span, as in the SVG
        const at = Math.min(AXIS_WIDTH - 1, col((task.start + task.renderEnd) / 2))
        bar = ' '.repeat(at) + colored(milestone, task)
      } else {
        const start = Math.min(AXIS_WIDTH - 1, col(task.start))
        // A task with no length still shows as one character
        const end = Math.max(start + 1, col(task.renderEnd))
        bar = ' '.repeat(start) + colored(barChar(task, useAscii).repeat(end - start), task)
      }
      // Tags are written after the bar; a milestone's shows in its mark
      const tags = task.tags.filter(tag => tag !== 'milestone')
      const visible = bar.replace(/\x1b\[[0-9;]*m/g, '').length
      const tail = tags.length > 0 ? ' '.repeat(Math.max(1, AXIS_WIDTH + 2 - visible)) + tags.join(' ') : ''
      out.push(`${(indent + task.name).padEnd(nameW)} ${V}${bar}${tail}`.trimEnd())
    }
  }

  // The axis: a tick mark under each tick time, its label starting below it.
  // A label that would run into the one before is left out
  const sample = formatAxis(from, diagram.axisFormat)
  const room = Math.max(2, Math.floor(AXIS_WIDTH / (sample.length + 2)))
  const ticks = chooseTicks(from, to, room).map(t => ({ at: col(t), label: formatAxis(t, diagram.axisFormat) }))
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
