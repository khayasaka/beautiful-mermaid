import type { GanttDiagram, GanttTag } from './types.ts'
import type { RenderOptions } from '../types.ts'
import { estimateTextWidth, FONT_SIZES, FONT_WEIGHTS } from '../styles.ts'
import { DAY_MS, formatAxis, isExcluded, startOfDay } from './dates.ts'

// ============================================================================
// Gantt layout
//
// A label column on the left (section headings, then their task names) and a
// time axis on the right: one row per task, its bar running from its start
// to its end along the axis, the axis ticks below the rows. No graph layout
// is needed: x comes from the time, y from the order the tasks are written.
// ============================================================================

export interface PositionedGanttTask {
  id: string
  name: string
  tags: GanttTag[]
  sectionIndex: number
  /** Row center. */
  y: number
  /** Bar left x and width; for a milestone, the diamond's center x and its half width. */
  x: number
  width: number
  height: number
  isMilestone: boolean
}

export interface PositionedGanttSection {
  name: string
  index: number
  /** Band top and height: the heading row (when named) and the task rows. */
  y: number
  height: number
}

export interface PositionedGanttTick {
  x: number
  label: string
}

export interface PositionedGantt {
  width: number
  height: number
  title?: { text: string; x: number; y: number }
  /** Left x of the label column. */
  labelX: number
  /** The plot area the bars, grid lines and excluded days fill. */
  chart: { x: number; y: number; width: number; height: number }
  /** Baseline of the tick labels. */
  axisLabelY: number
  sections: PositionedGanttSection[]
  tasks: PositionedGanttTask[]
  ticks: PositionedGanttTick[]
  /** Runs of excluded days, as x ranges inside the chart. */
  excluded: { x: number; width: number }[]
  /** Vertical markers: a line across the chart at x, the name above it. */
  markers: { name: string; x: number }[]
  /** Center of the row the markers' names stand on, above the chart. */
  markerLabelY: number
}

const GANTT = {
  padding: 24,
  titleHeight: 44,
  /** Height of a section's heading row. */
  headingHeight: 26,
  rowHeight: 30,
  barHeight: 18,
  /** Gap between the label column and the chart. */
  labelGap: 20,
  /** Width of the chart, the time axis. */
  chartWidth: 600,
  /** Space inside the chart's ends, so a milestone at either end is drawn whole. */
  chartInset: 12,
  /** Gap below the last row, then the height of the tick labels. */
  axisGap: 8,
  axisLabelHeight: 22,
  /** Space kept around each tick label. */
  tickGap: 24,
  /** Above this many days, excluded days are too thin to draw. */
  maxExcludedDays: 732,
  /** Height of the row above the chart that holds the vertical markers' names. */
  markerLabelHeight: 22,
} as const

const MINUTE = 60_000
const HOUR = 3_600_000

/** A tick interval: the first tick at or after `from`, and the tick after `t`. */
interface Interval {
  first: (from: number) => number
  next: (t: number) => number
}

const fixed = (step: number, offset = 0): Interval => ({
  first: from => Math.ceil((from - offset) / step) * step + offset,
  next: t => t + step,
})

const monthly = (months: number): Interval => {
  const shift = (t: number, by: number): number => {
    const d = new Date(t)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1)
  }
  return {
    first: from => {
      const d = new Date(from)
      // The first month boundary at or after `from` on the interval's grid (Jan, Apr, Jul, Oct for 3)
      let t = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / months) * months, 1)
      while (t < from) t = shift(t, months)
      return t
    },
    next: t => shift(t, months),
  }
}

// Where weeks starting on `weekStart` (0 Sunday to 6 Saturday) fall, from the
// epoch, a Thursday. Weeks start on Mondays unless `weekday` says otherwise,
// where d3's timeWeek (used by Mermaid) starts them on Sundays: a Sunday tick
// falls in the middle of the weekend that `excludes weekends` shades
const weekOffset = (weekStart: number): number => ((weekStart - 4 + 7) % 7) * DAY_MS

/** Tick intervals from the finest to the coarsest. */
const intervals = (weekStart: number): Interval[] => [
  ...[1, 5, 15, 30].map(n => fixed(n * MINUTE)),
  ...[1, 3, 6, 12].map(n => fixed(n * HOUR)),
  fixed(DAY_MS),
  fixed(2 * DAY_MS),
  fixed(7 * DAY_MS, weekOffset(weekStart)),
  fixed(14 * DAY_MS, weekOffset(weekStart)),
  ...[1, 3, 6, 12, 24, 60, 120].map(monthly),
]

/** The interval a `tickInterval` line names. */
function namedInterval({ count, unit }: NonNullable<GanttDiagram['tickInterval']>, weekStart: number): Interval {
  switch (unit) {
    case 'millisecond': return fixed(count)
    case 'second': return fixed(count * 1000)
    case 'minute': return fixed(count * MINUTE)
    case 'hour': return fixed(count * HOUR)
    case 'day': return fixed(count * DAY_MS)
    case 'week': return fixed(count * 7 * DAY_MS, weekOffset(weekStart))
    case 'month': return monthly(count)
  }
}

/**
 * The ticks of `interval` between `from` and `to`, or undefined when there
 * are more than `limit`: an interval far too fine for the span (1millisecond
 * over a year) is given up early rather than counted out.
 */
const ticksOf = (interval: Interval, from: number, to: number, limit: number): number[] | undefined => {
  const ticks: number[] = []
  for (let t = interval.first(from); t <= to; t = interval.next(t)) {
    if (ticks.length === limit) return undefined
    ticks.push(t)
  }
  return ticks
}

/** A `tickInterval` that gives more ticks than this is left out, and ticks are picked to fit. */
const MAX_NAMED_TICKS = 500

/**
 * The tick times: those of the chart's `tickInterval`, or else of the finest
 * interval that gives at most `room` ticks between `from` and `to` (the
 * coarsest when none does). Shared by the SVG layout and the ASCII renderer,
 * so both mark the same times.
 */
export function chooseTicks(diagram: GanttDiagram, from: number, to: number, room: number): number[] {
  if (diagram.tickInterval) {
    const named = ticksOf(namedInterval(diagram.tickInterval, diagram.weekStart), from, to, MAX_NAMED_TICKS)
    if (named) return named
  }
  const all = intervals(diagram.weekStart)
  for (const interval of all) {
    const ticks = ticksOf(interval, from, to, room)
    if (ticks) return ticks
  }
  return ticksOf(all[all.length - 1]!, from, to, Infinity)!
}

/**
 * The time a chart spans: from the earliest start to the latest end, the
 * vertical markers included. One with no length gets a day, so it has a width.
 */
export function chartSpan(diagram: GanttDiagram): { from: number; to: number } {
  const all = diagram.sections.flatMap(section => section.tasks)
  const starts = [...all.map(task => task.start), ...diagram.markers.map(marker => marker.at)]
  const ends = [...all.map(task => Math.max(task.end, task.renderEnd)), ...diagram.markers.map(marker => marker.at)]
  const from = starts.length > 0 ? Math.min(...starts) : 0
  let to = ends.length > 0 ? Math.max(...ends) : DAY_MS
  if (to <= from) to = from + DAY_MS
  return { from, to }
}

export function layoutGanttDiagram(diagram: GanttDiagram, _options: RenderOptions = {}): PositionedGantt {
  const labelW = (text: string): number => estimateTextWidth(text, FONT_SIZES.nodeLabel, FONT_WEIGHTS.nodeLabel)
  const headingW = (text: string): number => estimateTextWidth(text, FONT_SIZES.groupHeader, FONT_WEIGHTS.groupHeader)
  const tickW = (text: string): number => estimateTextWidth(text, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)

  const all = diagram.sections.flatMap(section => section.tasks)
  const labelColumn = Math.max(
    0,
    ...diagram.sections.map(section => (section.name ? headingW(section.name) : 0)),
    ...all.map(task => labelW(task.name)),
  )

  const { from, to } = chartSpan(diagram)

  const labelX = GANTT.padding
  const chartX = labelX + labelColumn + GANTT.labelGap
  const plotX = chartX + GANTT.chartInset
  const plotW = GANTT.chartWidth - GANTT.chartInset * 2
  const xOf = (t: number): number => plotX + ((t - from) / (to - from)) * plotW

  let y = GANTT.padding + (diagram.title ? GANTT.titleHeight : 0)
  // Vertical markers' names go on a row of their own above the chart
  const markerLabelY = y + GANTT.markerLabelHeight / 2
  if (diagram.markers.length > 0) y += GANTT.markerLabelHeight
  const chartY = y
  const sections: PositionedGanttSection[] = []
  const tasks: PositionedGanttTask[] = []
  for (const [index, section] of diagram.sections.entries()) {
    const top = y
    if (section.name) y += GANTT.headingHeight
    for (const task of section.tasks) {
      const center = y + GANTT.rowHeight / 2
      const isMilestone = task.tags.includes('milestone')
      if (isMilestone) {
        // Drawn at the middle of its span, as in Mermaid
        tasks.push({
          id: task.id, name: task.name, tags: task.tags, sectionIndex: index, y: center,
          x: xOf((task.start + task.renderEnd) / 2), width: GANTT.barHeight / 2, height: GANTT.barHeight, isMilestone,
        })
      } else {
        const x = xOf(task.start)
        tasks.push({
          id: task.id, name: task.name, tags: task.tags, sectionIndex: index, y: center,
          // A task with no length still shows as a thin bar
          x, width: Math.max(2, xOf(task.renderEnd) - x), height: GANTT.barHeight, isMilestone,
        })
      }
      y += GANTT.rowHeight
    }
    sections.push({ name: section.name, index, y: top, height: y - top })
  }
  const chartH = y - chartY

  // The chart's tickInterval, or the finest interval whose labels fit side by side
  const sample = formatAxis(from, diagram.axisFormat)
  const room = Math.max(2, Math.floor(plotW / (tickW(sample) + GANTT.tickGap)))
  const ticks = chooseTicks(diagram, from, to, room).map(t => ({ x: xOf(t), label: formatAxis(t, diagram.axisFormat) }))
  // A tickInterval can set ticks closer than their labels: a label that would
  // run into the one before is left out, its grid line kept
  let lastRight = -Infinity
  for (const tick of ticks) {
    const half = tickW(tick.label) / 2
    if (tick.x - half < lastRight + GANTT.tickGap / 2) tick.label = ''
    else lastRight = tick.x + half
  }

  const markers = diagram.markers.map(marker => ({ name: marker.name, x: xOf(marker.at) }))

  // Runs of excluded days, merged where they touch
  const excluded: { x: number; width: number }[] = []
  const hasExcludes = diagram.excludes.weekdays.length > 0 || diagram.excludes.dates.length > 0
  if (hasExcludes && (to - from) / DAY_MS <= GANTT.maxExcludedDays) {
    for (let day = startOfDay(from); day < to; day += DAY_MS) {
      if (!isExcluded(day, diagram.excludes)) continue
      const x1 = xOf(Math.max(day, from))
      const x2 = xOf(Math.min(day + DAY_MS, to))
      const last = excluded[excluded.length - 1]
      if (last && Math.abs(last.x + last.width - x1) < 0.01) last.width = x2 - last.x
      else excluded.push({ x: x1, width: x2 - x1 })
    }
  }

  const axisLabelY = y + GANTT.axisGap + GANTT.axisLabelHeight / 2
  // Wide enough for a tick label or a marker's name centered near the chart's right end
  const rightmost = Math.max(
    chartX + GANTT.chartWidth,
    ...ticks.filter(tick => tick.label).map(tick => tick.x + tickW(tick.label) / 2),
    ...markers.map(marker => marker.x + tickW(marker.name) / 2),
  )
  const width = rightmost + GANTT.padding
  const height = y + GANTT.axisGap + GANTT.axisLabelHeight + GANTT.padding

  return {
    width,
    height,
    ...(diagram.title ? { title: { text: diagram.title, x: width / 2, y: GANTT.padding + 16 } } : {}),
    labelX,
    chart: { x: chartX, y: chartY, width: GANTT.chartWidth, height: chartH },
    axisLabelY,
    sections,
    tasks,
    ticks,
    excluded,
    markers,
    markerLabelY,
  }
}
