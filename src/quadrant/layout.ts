import type { QuadrantChart } from './types.ts'
import type { PositionedQuadrant, PositionedQuadrantText } from './renderer.ts'
import type { RenderOptions } from '../types.ts'
import { pointStyle } from './parser.ts'
import { measureTextWidth } from '../text-metrics.ts'

// ============================================================================
// Quadrant chart layout
//
// Follows Mermaid's quadrantBuilder.ts: a square plot split into quadrants
// 1-4 (top-right, top-left, bottom-left, bottom-right), the title above it,
// the y-axis labels turned on their side left of it, and the x-axis labels
// below it when there are points, above it when there are none. An axis
// with both ends written centers each label on its half; with only its low
// end, the label starts at the low corner. A quadrant's name sits at the top
// of the quadrant when there are points, in its middle when there are none.
// A point's name sits below the point.
//
// Where Mermaid lets text run out of its place, this makes room: the plot
// grows to hold the widest quadrant name and axis label on its half, and a
// point's name is kept inside the plot, moved in from the side it would cross
// and set above the point where it would cross the bottom edge.
// ============================================================================

export const QUADRANT = {
  padding: 20,
  /** The plot's least width and height. */
  plot: 420,
  titleSize: 18,
  titleWeight: 600,
  titlePad: 10,
  axisSize: 13,
  axisWeight: 400,
  axisPad: 6,
  quadrantSize: 14,
  quadrantWeight: 500,
  /** Gap above a quadrant's name when it sits at the top. */
  quadrantTopPad: 8,
  pointSize: 12,
  pointWeight: 400,
  /** Gap between a point's edge and its name. */
  pointTextPad: 3,
  pointRadius: 5,
  /** Least gap kept between text and the plot's edges. */
  inset: 8,
} as const

interface Box { x1: number; y1: number; x2: number; y2: number }

/** A box of the given size around a middle point. */
function centered(x: number, y: number, w: number, h: number): Box {
  return { x1: x - w / 2, y1: y - h / 2, x2: x + w / 2, y2: y + h / 2 }
}

/** The area two boxes share. */
function overlap(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1))
}

export function layoutQuadrantDiagram(chart: QuadrantChart, _options: RenderOptions = {}): PositionedQuadrant {
  const Q = QUADRANT
  const hasPoints = chart.points.length > 0
  const xLow = chart.xAxis?.low
  const xHigh = chart.xAxis?.high
  const yLow = chart.yAxis?.low
  const yHigh = chart.yAxis?.high

  const width = (text: string | undefined, size: number, weight: number): number =>
    text ? measureTextWidth(text, size, weight) : 0
  const axisW = (text: string | undefined): number => width(text, Q.axisSize, Q.axisWeight)

  // Room around the plot, as in Mermaid's calculateSpace
  const titleSpace = chart.title ? Q.titleSize + Q.titlePad * 2 : 0
  const xAxisSpace = xLow || xHigh ? Q.axisSize + Q.axisPad * 2 : 0
  const yAxisSpace = yLow || yHigh ? Q.axisSize + Q.axisPad * 2 : 0
  const xAxisOnTop = !hasPoints

  // The plot's size: each half holds its quadrant names and axis label
  const halfFor = (w: number): number => (w > 0 ? (w + Q.inset * 2) * 2 : 0)
  const quadrantW = chart.quadrantLabels.map(text => width(text, Q.quadrantSize, Q.quadrantWeight))
  const pointW = chart.points.map(p => width(p.label, Q.pointSize, Q.pointWeight))
  const plotW = Math.max(
    Q.plot,
    ...quadrantW.map(halfFor),
    xHigh ? Math.max(halfFor(axisW(xLow)), halfFor(axisW(xHigh))) : axisW(xLow) + Q.inset,
    ...pointW.map(w => w + Q.inset * 2),
  )
  const plotH = Math.max(
    Q.plot,
    yHigh ? Math.max(halfFor(axisW(yLow)), halfFor(axisW(yHigh))) : axisW(yLow) + Q.inset,
  )

  // The chart's width, widened for a long title, with the plot centered in it
  const titleW = width(chart.title, Q.titleSize, Q.titleWeight)
  const bodyW = yAxisSpace + plotW
  const innerW = Math.max(bodyW, titleW)
  const chartW = Q.padding * 2 + innerW
  const chartH = Q.padding * 2 + titleSpace + xAxisSpace + plotH
  const plot = {
    x: Q.padding + (innerW - bodyW) / 2 + yAxisSpace,
    y: Q.padding + titleSpace + (xAxisOnTop ? xAxisSpace : 0),
    width: plotW,
    height: plotH,
  }
  const halfW = plotW / 2
  const halfH = plotH / 2

  const quadrants = ([
    [plot.x + halfW, plot.y],
    [plot.x, plot.y],
    [plot.x, plot.y + halfH],
    [plot.x + halfW, plot.y + halfH],
  ] as const).map(([x, y], i) => ({
    x,
    y,
    width: halfW,
    height: halfH,
    label: {
      text: chart.quadrantLabels[i]!,
      x: x + halfW / 2,
      // The text's middle: at the top of the quadrant when there are points, else in its middle
      y: hasPoints ? y + Q.quadrantTopPad + Q.quadrantSize / 2 : y + halfH / 2,
      anchor: 'middle' as const,
    },
  }))

  // Axis labels, each given by its middle (or its start, for a low end alone)
  const axisLabels: PositionedQuadrantText[] = []
  const xRow = xAxisOnTop ? Q.padding + titleSpace + Q.axisPad + Q.axisSize / 2 : plot.y + plotH + Q.axisPad + Q.axisSize / 2
  if (xLow) {
    axisLabels.push(xHigh
      ? { text: xLow, x: plot.x + halfW / 2, y: xRow, anchor: 'middle' }
      : { text: xLow, x: plot.x, y: xRow, anchor: 'start' })
  }
  if (xHigh) axisLabels.push({ text: xHigh, x: plot.x + halfW * 1.5, y: xRow, anchor: 'middle' })
  // Turned a quarter left, so a label's start is at its bottom
  const yColumn = plot.x - yAxisSpace + Q.axisPad + Q.axisSize / 2
  if (yLow) {
    axisLabels.push(yHigh
      ? { text: yLow, x: yColumn, y: plot.y + halfH * 1.5, anchor: 'middle', rotate: true }
      : { text: yLow, x: yColumn, y: plot.y + plotH, anchor: 'start', rotate: true })
  }
  if (yHigh) axisLabels.push({ text: yHigh, x: yColumn, y: plot.y + halfH / 2, anchor: 'middle', rotate: true })

  // The points' marks, then their names. A name goes below its point as in
  // Mermaid, or where that would cover another name, a mark or a quadrant's
  // name, above, right or left of it, whichever is first clear; if none is,
  // where it covers least. Names are placed in the order written, so the
  // first written keep Mermaid's place
  const marks = chart.points.map(p => {
    const style = pointStyle(chart, p)
    return { p, style, radius: style.radius ?? Q.pointRadius, x: plot.x + p.x * plotW, y: plot.y + (1 - p.y) * plotH }
  })
  const nameBoxes = quadrants
    .map((q, i) => (q.label.text ? centered(q.label.x, q.label.y, quadrantW[i]!, Q.quadrantSize) : undefined))
    .filter((box): box is Box => box !== undefined)
  const markBoxes = marks.map(m => centered(m.x, m.y, m.radius * 2, m.radius * 2))
  const taken: Box[] = [...nameBoxes, ...markBoxes]
  const inPlot = (x: number, y: number, w: number): { x: number; y: number } => ({
    x: Math.min(Math.max(x, plot.x + Q.inset + w / 2), plot.x + plotW - Q.inset - w / 2),
    y: Math.min(Math.max(y, plot.y + Q.inset / 2 + Q.pointSize / 2), plot.y + plotH - Q.inset / 2 - Q.pointSize / 2),
  })
  const placed = marks.map(({ x, y, radius }, i) => {
    const w = pointW[i]!
    const gap = radius + Q.pointTextPad
    const candidates = [
      inPlot(x, y + gap + Q.pointSize / 2, w),
      inPlot(x, y - gap - Q.pointSize / 2, w),
      inPlot(x + gap + w / 2, y, w),
      inPlot(x - gap - w / 2, y, w),
    ]
    // Its own mark is not in the way
    const own = markBoxes[i]
    const others = taken.filter(box => box !== own)
    const cover = (c: { x: number; y: number }): number =>
      others.reduce((sum, box) => sum + overlap(centered(c.x, c.y, w, Q.pointSize), box), 0)
    const best = candidates.find(c => cover(c) === 0)
      ?? candidates.reduce((a, b) => (cover(b) < cover(a) ? b : a))
    taken.push(centered(best.x, best.y, w, Q.pointSize))
    return best
  })

  // In the order Mermaid draws them: it adds each point before the others,
  // so the first written is drawn last, on top
  const points = marks
    .map(({ p, style, radius, x, y }, i) => ({
      label: p.label,
      x,
      y,
      radius,
      ...(style.color ? { color: style.color } : {}),
      ...(style.strokeColor ? { strokeColor: style.strokeColor } : {}),
      ...(style.strokeWidth ? { strokeWidth: style.strokeWidth } : {}),
      labelX: placed[i]!.x,
      labelY: placed[i]!.y,
    }))
    .reverse()

  return {
    width: chartW,
    height: chartH,
    ...(chart.title ? { title: { text: chart.title, x: chartW / 2, y: Q.padding + Q.titlePad + Q.titleSize / 2, anchor: 'middle' as const } } : {}),
    plot,
    quadrants,
    axisLabels,
    points,
  }
}
